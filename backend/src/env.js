import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';

export const projectRoot = fileURLToPath(new URL('../../', import.meta.url));
// Absolute path preserves the existing root .env behavior from any working directory.
export function loadEnvironment() {
  config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });
  return process.env;
}
