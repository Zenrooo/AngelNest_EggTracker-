import express from 'express';
import { safeDatabaseError } from './database.js';

export const EGG_SIZES_SQL = 'SELECT size_id, size_name, unit_price FROM public.egg_size ORDER BY size_id';

export function createApp(database) {
  const app = express();
  app.disable('x-powered-by');
  app.get('/api/health', (_request, response) => {
    response.json({ status: 'ok', application: 'EggTrack' });
  });
  app.get('/api/egg-sizes', async (_request, response) => {
    response.set('Cache-Control', 'no-store');
    try {
      const result = await database.query(EGG_SIZES_SQL);
      response.json({ eggSizes: result.rows });
    } catch (error) {
      response.status(503).json({ error: safeDatabaseError(error) });
    }
  });
  return app;
}
