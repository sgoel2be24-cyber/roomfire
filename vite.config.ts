import { defineConfig } from 'vite';
export default defineConfig({ base: './', build: { target: 'es2022', chunkSizeWarningLimit: 1500, assetsInlineLimit: 0 }, worker: { format: 'es' }, server: { host: true }, test: { include: ['test/**/*.test.ts'] } } as never);
