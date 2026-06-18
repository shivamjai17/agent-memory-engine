import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Dev proxy so the SPA can call the API at /api without CORS fuss.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://localhost:4000', changeOrigin: true },
    },
  },
});
