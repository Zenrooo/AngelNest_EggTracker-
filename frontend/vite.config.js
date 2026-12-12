import { defineConfig, loadEnv } from 'vite';
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  // Existing files use Next.js names. Expose ONLY these two public settings.
  const url = env.VITE_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';
  if (key.startsWith('sb_secret_')) throw new Error('A publishable key is required.');
  if (key.split('.').length === 3) {
    const claims = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString());
    if (claims.role !== 'anon') throw new Error('Privileged keys must never enter the frontend.');
  }
  return {
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(url),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(key),
    },
    // Two pages: index.html (staff app) and customer.html (customer sign-in and portal).
    build: { rollupOptions: { input: { main: 'index.html', customer: 'customer.html', store: 'store.html' } } },
    server: { proxy: { '/api': 'http://127.0.0.1:3000' } },
    preview: { proxy: { '/api': 'http://127.0.0.1:3000' } },
  };
});
