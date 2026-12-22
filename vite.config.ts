import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { readFileSync } from 'node:fs';

// Each production build gets an id, baked into the app and also written to
// /version.json. An open website tab polls that file: a different id means a
// newer deploy is live (src/lib/update-check.ts).
const BUILD_ID = new Date().toISOString();

function versionFile(): Plugin {
  return {
    name: 'stockbolt-version-file',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build_id: BUILD_ID }) });
    },
  };
}

/** `vite preview` answers with the live site's headers (public/_headers, the
 *  "/*" block Cloudflare serves), so the browser tests run under the real
 *  Content-Security-Policy. The one addition is this computer's own test database. */
function liveHeaders(): Record<string, string> {
  const text = readFileSync(path.resolve(__dirname, 'public/_headers'), 'utf8');
  const block = text.split(/\r?\n(?=\S)/).find((b) => b.trimStart().startsWith('/*')) ?? '';
  const site = block.split(/\r?\n/).slice(1).map((l) => l.trim()).filter(Boolean)
    .map((l) => { const i = l.indexOf(':'); return { key: l.slice(0, i).trim(), value: l.slice(i + 1).trim() }; });
  return Object.fromEntries(site
    .filter((h) => h.key !== 'Strict-Transport-Security')   // localhost has no https
    .map((h) => [h.key, h.value.replace("connect-src 'self'", "connect-src 'self' http://127.0.0.1:* http://localhost:*")]));
}

export default defineConfig({
  plugins: [react(), versionFile()],
  define: {
    __BUILD_ID__: JSON.stringify(BUILD_ID),
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@core': path.resolve(__dirname, './src/core'),
      '@data': path.resolve(__dirname, './src/data'),
      '@modules': path.resolve(__dirname, './src/modules'),
      '@components': path.resolve(__dirname, './src/components'),
      '@ui': path.resolve(__dirname, './src/ui'),
      '@lib': path.resolve(__dirname, './src/lib'),
      '@i18n': path.resolve(__dirname, './src/i18n'),
      '@store': path.resolve(__dirname, './src/store'),
      '@types': path.resolve(__dirname, './src/types'),
    },
  },
  server: {
    port: 5173,
    open: false,
  },
  preview: { headers: liveHeaders() },
  build: {
    rollupOptions: {
      output: {
        // Split rarely-changing vendor libraries into their own chunks so
        // returning browsers keep them cached across deploys — only the
        // (much smaller) app chunk changes when we ship. Route pages are
        // already lazy; recharts/xlsx/framer-motion split naturally.
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          'vendor-supabase': ['@supabase/supabase-js'],
          'vendor-state': ['@tanstack/react-query', 'zustand'],
          'vendor-i18n': ['i18next', 'react-i18next'],
        },
      },
    },
  },
});
