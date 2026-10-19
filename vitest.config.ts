import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Node needs the legacy pdf.js build; src code imports plain 'pdfjs-dist'.
    alias: [{ find: /^pdfjs-dist$/, replacement: 'pdfjs-dist/legacy/build/pdf.mjs' }],
  },
  test: {
    environment: 'node',
    testTimeout: 60000,
    include: ['tests/**/*.test.ts'],
  },
});
