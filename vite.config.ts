import { defineConfig } from 'vite';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

const stamp = `${pkg.version}-${Date.now().toString(36)}`;

export default defineConfig({
  plugins: [{
    name: 'sw-version',
    apply: 'build',
    closeBundle() {
      const f = 'dist/sw.js';
      if (existsSync(f)) writeFileSync(f, readFileSync(f, 'utf8').replace('__SW_VERSION__', stamp));
    },
  }],
  define: {
    __VERSION__: JSON.stringify(pkg.version),
    __BUILD__: JSON.stringify(new Date().toISOString().slice(0, 16).replace('T', ' ')),
  },
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    sourcemap: false,
    modulePreload: { polyfill: false },
  },
  server: { port: 5173 },
  preview: { port: 4173 },
});
