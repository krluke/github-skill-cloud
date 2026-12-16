import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'tsup';

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig([
  {
    entry: {
      cli: 'src/cli.ts',
      index: 'src/index.ts',
      node: 'src/entrypoints/node.ts',
    },
    format: ['esm'],
    target: 'node20',
    platform: 'node',
    dts: true,
    clean: true,
    splitting: false,
    sourcemap: false,
  },
  {
    entry: { worker: 'src/entrypoints/worker.ts' },
    format: ['esm'],
    target: 'es2022',
    platform: 'neutral',
    dts: false,
    clean: false,
    splitting: false,
    sourcemap: false,
    loader: { '.woff': 'binary' },
    noExternal: [/.*/],
    esbuildOptions(options) {
      options.alias = {
        ...options.alias,
        fs: path.resolve(root, 'src/shims/fs.ts'),
      };
    },
  },
]);
