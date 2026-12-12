import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';

export const projectRoot = fileURLToPath(new URL('../../', import.meta.url));
// Absolute path preserves the existing root .env behavior from any working directory.
export function loadEnvironment() {
  // Hosted staging must use its own injected settings and never inherit local production credentials.
  if(process.env.EGGTRACK_ENVIRONMENT!=='staging')config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });
  return process.env;
}
