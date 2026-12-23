// Builds one of the three web apps against the local emulators (demo project) into .cache/, never into the real dist/.
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const appName = process.env.E2E_APP;
const root = path.resolve(here, '..', '..', `web-${appName}`);
const require = createRequire(path.join(root, 'package.json'));
const load = async (id) => {
  const mod = await import(pathToFileURL(require.resolve(id)).href);
  return mod.default?.default ?? mod.default ?? mod;
};
const react = await load('@vitejs/plugin-react');
const tailwindcss = await load('@tailwindcss/vite');

export default {
  root,
  envDir: root,
  logLevel: 'warn',
  plugins: [react(), tailwindcss()],
  build: { outDir: path.join(here, '.cache', appName), emptyOutDir: true, minify: false, reportCompressedSize: false, chunkSizeWarningLimit: 10_000 },
};
