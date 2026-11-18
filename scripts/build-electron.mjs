import * as esbuild from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const watch = process.argv.includes('--watch');

const mainConfig = {
  entryPoints: [path.join(rootDir, 'src/main/index.ts')],
  outfile: path.join(rootDir, 'dist/main/index.js'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  sourcemap: true,
};

const preloadConfig = {
  entryPoints: [path.join(rootDir, 'src/preload/index.ts')],
  outfile: path.join(rootDir, 'dist/preload/index.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  sourcemap: true,
};

if (watch) {
  const [mainCtx, preloadCtx] = await Promise.all([
    esbuild.context(mainConfig),
    esbuild.context(preloadConfig),
  ]);
  await Promise.all([mainCtx.watch(), preloadCtx.watch()]);
  console.log('[build-electron] watching main & preload...');
} else {
  await Promise.all([esbuild.build(mainConfig), esbuild.build(preloadConfig)]);
  console.log('[build-electron] built dist/main/index.js and dist/preload/index.cjs');
}
