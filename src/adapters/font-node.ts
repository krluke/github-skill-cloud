import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFontProvider, type FontKey, type FontProvider } from './font.js';

export const FONT_FILES: Record<FontKey, string> = {
  sans: 'Inter-Bold.woff',
  condensed: 'RobotoCondensed-Bold.woff',
  mono: 'JetBrainsMono-Bold.woff',
};

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

export function fontDirCandidates(): string[] {
  const dirs: string[] = [];
  const fromEnv = process.env.SKILL_CLOUD_FONT_DIR;
  if (fromEnv) dirs.push(path.resolve(fromEnv));
  dirs.push(path.resolve(moduleDir, '../assets/fonts')); // dist/node.js -> /app/assets/fonts
  dirs.push(path.resolve(moduleDir, '../../assets/fonts')); // src/adapters -> repo/assets
  dirs.push(path.resolve(process.cwd(), 'assets/fonts'));
  dirs.push('/app/assets/fonts'); // Docker image working directory
  return [...new Set(dirs)];
}

/** Node/Bun/Docker font provider: reads bundled .woff files once, then caches. */
export function createNodeFontProvider(options: { fontDir?: string } = {}): FontProvider {
  const fileCache = new Map<FontKey, Uint8Array>();
  return createFontProvider((key) => {
    const cached = fileCache.get(key);
    if (cached) return cached;

    const fileName = FONT_FILES[key];
    const dirs = options.fontDir
      ? [path.resolve(options.fontDir)]
      : fontDirCandidates();
    const found = dirs.map((dir) => path.join(dir, fileName)).find((file) => fs.existsSync(file));
    if (!found) {
      throw new Error(
        `font file "${fileName}" not found. Looked in: ${dirs.join(', ')}. ` +
          'Set SKILL_CLOUD_FONT_DIR to the directory containing the bundled fonts.',
      );
    }
    const data = fs.readFileSync(found);
    fileCache.set(key, data);
    return data;
  });
}

let shared: FontProvider | undefined;

/** Process-wide Node font provider used by the CLI and the library API. */
export function defaultNodeFonts(): FontProvider {
  shared ??= createNodeFontProvider();
  return shared;
}
