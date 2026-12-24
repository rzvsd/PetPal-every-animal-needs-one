import { defineConfig } from 'vitest/config';
import { loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The only variables the app may read. Values come from the shell or the .env
// files and end up in the public bundle, so never add a secret here. A name
// that is missing from this list is simply undefined in the app.
const CLIENT_ENV = [
  'REACT_APP_SUPABASE_URL',
  'REACT_APP_SUPABASE_ANON_KEY',
  'REACT_APP_SUPABASE_DEMO_EMAIL',
  'REACT_APP_SUPABASE_DEMO_PASSWORD',
  'REACT_APP_ALLOW_LOCAL_DEMO',
  'REACT_APP_AUTH_LINK_HOST',
  'REACT_APP_BUILD_PROFILE',
  'REACT_APP_ENABLE_MATCH',
  'REACT_APP_ENABLE_SUPPORT_PETPAL',
  'REACT_APP_SUPPORT_EMAIL',
  'REACT_APP_VERSION',
];

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, ['REACT_APP_', 'PUBLIC_URL', 'GENERATE_SOURCEMAP']);
  const publicUrl = (env.PUBLIC_URL || '').replace(/\/$/, '');
  const define = {
    'process.env': '{}',
    'process.env.PUBLIC_URL': JSON.stringify(publicUrl),
  };
  for (const name of CLIENT_ENV) {
    define[`process.env.${name}`] = env[name] === undefined ? 'undefined' : JSON.stringify(env[name]);
  }

  return {
    plugins: [react(), tailwindcss()],
    base: `${publicUrl}/`,
    // Tests read the real process.env, so local .env files cannot change them.
    define: mode === 'test' ? {} : define,
    server: { host: '127.0.0.1', port: 3000, strictPort: true, open: true },
    preview: { host: '127.0.0.1', port: 3000, strictPort: true },
    build: {
      // Capacitor copies this folder into the Android app (capacitor.config.ts).
      outDir: 'build',
      // The oldest browsers in the package.json browserslist (Opera Mobile 80
      // is Chrome 94).
      target: ['chrome94', 'edge109', 'firefox121', 'safari16.6', 'ios16.6'],
      sourcemap: env.GENERATE_SOURCEMAP === 'true',
      chunkSizeWarningLimit: 1200,
    },
    test: {
      environment: 'jsdom',
      globals: true,
      mockReset: true,
      include: ['src/**/*.test.{js,jsx}'],
      env: { PUBLIC_URL: '' },
    },
  };
});
