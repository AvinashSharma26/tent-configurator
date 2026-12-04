import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        // three.js is the heaviest dependency: keep it in its own long-cached chunk
        manualChunks: { three: ['three'] },
      },
    },
  },
});
