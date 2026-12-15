import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';

export default {
  root: 'web',
  plugins: [react()],
  build: { outDir: fileURLToPath(new URL('./dist', import.meta.url)), emptyOutDir: true },
  // npm run dev:web serves the screens with live reload and passes API calls to npm run dev.
  server: { proxy: { '/api': 'http://127.0.0.1:3000' } },
};
