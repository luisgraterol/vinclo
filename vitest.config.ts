import { defineConfig } from 'vitest/config';
import { resolve } from 'path';

export default defineConfig({
  resolve: {
    alias: {
      '@lib': resolve(__dirname, 'lib'),
      '@': resolve(__dirname),
    },
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
  },
});
