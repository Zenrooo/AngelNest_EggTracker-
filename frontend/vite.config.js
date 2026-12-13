import { defineConfig, loadEnv } from 'vite';
import {resolveApiBase} from './src/api-base.js';
import {callbackOrigin} from './src/callback-config.js';
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // Existing files use Next.js names. Expose ONLY these two public settings.
  const url = env.VITE_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';
  resolveApiBase(env.VITE_API_BASE_URL,mode==='staging');
  if(mode==='staging'){
    callbackOrigin(env.VITE_APP_ORIGIN,env.VITE_APP_ORIGIN,true);
    const staging=env.STAGING_SUPABASE_REF, production=env.PRODUCTION_SUPABASE_REF;
    if (!/^[a-z0-9]{20}$/.test(staging || '') || !/^[a-z0-9]{20}$/.test(production || '') ||
        staging===production || env.VITE_SUPABASE_URL!=='https://'+staging+'.supabase.co' || !env.VITE_SUPABASE_PUBLISHABLE_KEY) {
      throw new Error('Staging requires distinct project references and explicit staging public Auth settings.');
    }
  }
  if (key.startsWith('sb_secret_')) throw new Error('A publishable key is required.');
  if (key.split('.').length === 3) {
    const claims = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString());
    if (claims.role !== 'anon') throw new Error('Privileged keys must never enter the frontend.');
  }
  return {
    build: {rollupOptions: {input: {staff: 'index.html', customer: 'customer.html', recovery: 'recovery.html', store: 'store.html', signin: 'signin.html'}}},
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(url),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(key),
    },
    server: { proxy: { '/api': 'http://127.0.0.1:3000' } },
    preview: { proxy: { '/api': 'http://127.0.0.1:3000' } },
  };
});
