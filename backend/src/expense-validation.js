export function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '1900-01-01') return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function validAmount(value) {
  return ['number', 'string'].includes(typeof value) &&
    /^\d{1,7}(\.\d{1,2})?$/.test(String(value)) && Number(value) > 0;
}
export function bodyError(body, isCreate) {
  const keys = isCreate ? ['expense_desc', 'category_id', 'expense_date', 'amount'] : ['expense_desc'];
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(key => !keys.includes(key))) return 'Use only the supported JSON fields.';
  if (typeof body.expense_desc !== 'string' || !body.expense_desc.trim() || [...body.expense_desc.trim()].length > 100 ||
      body.expense_desc.includes('\u0000')) return 'Enter an expense description of 1 to 100 characters.';
  if (!isCreate) return;
  if (!validDate(body.expense_date)) return 'Enter a valid date as YYYY-MM-DD, from 1900 onward.';
  if (typeof body.category_id !== 'string' || !/^CT\d{2}$/.test(body.category_id)) return 'Enter a category ID such as CT02.';
  if (!validAmount(body.amount)) return 'Amount must be positive, at most 9999999.99, with up to two decimal places.';
}

