import pg from 'pg';
import { randomInt } from 'node:crypto';
import { poolOptions } from './database.js';

// LIKE preserves the approved columns, checks and indexes. Recreate the two foreign
// keys explicitly because PostgreSQL does not copy foreign keys with LIKE.
const setup = `
  CREATE TEMP TABLE employee (LIKE public.employee INCLUDING ALL) ON COMMIT PRESERVE ROWS;
  CREATE TEMP TABLE expense_category (LIKE public.expense_category INCLUDING ALL) ON COMMIT PRESERVE ROWS;
  CREATE TEMP TABLE expense (
    LIKE public.expense INCLUDING ALL,
    FOREIGN KEY (employee_id) REFERENCES pg_temp.employee(employee_id) ON UPDATE CASCADE ON DELETE RESTRICT,
    FOREIGN KEY (category_id) REFERENCES pg_temp.expense_category(category_id) ON UPDATE CASCADE ON DELETE RESTRICT
  ) ON COMMIT PRESERVE ROWS;
  INSERT INTO pg_temp.employee (employee_id, fname, lname, position, status)
    VALUES ('EMP-0001', 'Practice', 'Operator', 'Accountant', 'Active');
  INSERT INTO pg_temp.expense_category (category_id, category_name)
    SELECT category_id, category_name FROM public.expense_category;
`;
const fields = 'expense_id, expense_date::text, category_id, expense_desc, amount::text, employee_id';

export async function openPracticeExpenses(env, root) {
  const options = poolOptions(env, root);
  if (!options) throw Object.assign(new Error('Missing database configuration'), { code: 'DATABASE_NOT_CONFIGURED' });
  // A session pooler pins these tables to this one connection. Never reconnect
  // silently: a replacement session would have lost the presenter's dataset.
  const client = new pg.Client(options);
  client.on('error', () => console.error('Practice database session lost. Restart the practice server.'));
  try {
    await client.connect();
    await client.query('BEGIN READ WRITE');
    await client.query(setup);
    await client.query('COMMIT');
    await client.query('SET default_transaction_read_only = on');
  } catch (error) {
    await client.end().catch(() => {});
    throw error;
  }
  return {
    async create({ expense_date, category_id, expense_desc, amount }) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const id = 'EXP-' + String(randomInt(1000000)).padStart(6, '0');
        const { rows } = await client.query(
          `INSERT INTO pg_temp.expense (expense_id, expense_date, category_id, expense_desc, amount, employee_id)
           VALUES ($1, $2, $3, $4, $5, 'EMP-0001') ON CONFLICT (expense_id) DO NOTHING RETURNING ${fields}`,
          [id, expense_date, category_id, expense_desc, amount]);
        if (rows.length) return rows[0];
      }
      throw new Error('Unable to allocate a practice expense ID');
    },
    async get(id) {
      const { rows } = await client.query(`SELECT ${fields} FROM pg_temp.expense WHERE expense_id = $1`, [id]);
      return rows[0];
    },
    async update(id, description) {
      const { rows } = await client.query(
        `UPDATE pg_temp.expense SET expense_desc = $2 WHERE expense_id = $1 RETURNING ${fields}`, [id, description]);
      return rows[0];
    },
    close: () => client.end(),
  };
}
