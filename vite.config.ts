import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // Served by GitHub Pages at https://hotte-hy.github.io/systeme-d/
  base: '/systeme-d/',
  plugins: [react()],
  test: {
    environment: 'node',
  },
});
