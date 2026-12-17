import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import {
  ConfigError,
  loadConfigFile,
  parseOverride,
  type ConfigOverride,
} from './config/schema.js';
import { DEFAULT_SEED, generateCloud, type CloudResult } from './index.js';

const HELP = `Usage: skill-cloud [options]

Generate light and dark SVG skill clouds from a skills.yml file.

Options:
  -c, --config <path>   Skill definition file (.yml, .yaml, .json)  [default: skills.yml]
  -o, --out-dir <dir>   Directory for generated files                [default: dist]
      --light <path>    Light-mode SVG output path
      --dark <path>     Dark-mode SVG output path
      --seed <int>      Layout seed for deterministic output          [default: 42]
      --theme <name>    coral-navy | warm-earth | github-modern | ocean-teal | monochrome
      --shape <name>    rectangle | ellipse
      --font <name>     sans | condensed | mono | mixed
      --mode <name>     path | text
      --no-fill-gaps    Disable small fallback placements for skills that do not fit
      --preview         Write <out-dir>/preview.html showing both modes
      --stdout          Print the light-mode SVG to stdout (writes no files)
  -h, --help            Show this help
`;

const log = (message: string): void => {
  process.stderr.write(`${message}\n`);
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function writeIfChanged(filePath: string, content: string): 'written' | 'unchanged' {
  try {
    if (fs.readFileSync(filePath, 'utf8') === content) return 'unchanged';
  } catch {
    // Missing file: fall through and write it.
  }
  fs.mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
  return 'written';
}

function toUrl(fromFile: string, target: string): string {
  const relative = path.relative(path.dirname(path.resolve(fromFile)), path.resolve(target));
  return encodeURI(relative.split(path.sep).join('/'));
}

function renderPreviewHtml(
  result: CloudResult,
  lightPath: string,
  darkPath: string,
  previewPath: string,
): string {
  const { stats } = result;
  const meta =
    `${stats.skillCount} skills · ${stats.theme} · ${stats.shape} · ${stats.font} · ` +
    `seed ${stats.seed} · ${Math.round(stats.coverage * 100)}% coverage`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Skill cloud preview</title>
<style>
  body { margin: 0; font-family: system-ui, sans-serif; }
  section { padding: 24px 32px 32px; }
  h2 { margin: 0 0 16px; font-size: 14px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; }
  img { display: block; width: 100%; max-width: ${stats.width}px; height: auto; }
  .light { background: #ffffff; color: #1f2328; }
  .dark { background: #0d1117; color: #e6edf3; }
  .meta { margin: 0 0 16px; font-size: 12px; opacity: 0.65; }
</style>
</head>
<body>
<section class="light">
  <h2>Light mode</h2>
  <p class="meta">${meta}</p>
  <img src="${toUrl(previewPath, lightPath)}" alt="Skill cloud, light mode">
</section>
<section class="dark">
  <h2>Dark mode</h2>
  <p class="meta">${meta}</p>
  <img src="${toUrl(previewPath, darkPath)}" alt="Skill cloud, dark mode">
</section>
</body>
</html>
`;
}

function parseSeed(value: string | undefined): number {
  if (value === undefined) return DEFAULT_SEED;
  const seed = Number(value);
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new ConfigError(
      `--seed must be an integer between 0 and 4294967295 (received "${value}")`,
    );
  }
  return seed;
}

export function run(argv: string[]): number {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      options: {
        config: { type: 'string', short: 'c', default: 'skills.yml' },
        'out-dir': { type: 'string', short: 'o', default: 'dist' },
        light: { type: 'string' },
        dark: { type: 'string' },
        seed: { type: 'string' },
        theme: { type: 'string' },
        shape: { type: 'string' },
        font: { type: 'string' },
        mode: { type: 'string' },
        'no-fill-gaps': { type: 'boolean', default: false },
        preview: { type: 'boolean', default: false },
        stdout: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
      allowPositionals: false,
      strict: true,
    });
  } catch (error) {
    log(`skill-cloud: ${(error as Error).message}`);
    log('Run "skill-cloud --help" for usage.');
    return 1;
  }

  const { values } = parsed;
  if (values.help) {
    process.stdout.write(HELP);
    return 0;
  }

  try {
    const doc = loadConfigFile(values.config);
    const overrideInput: Record<string, unknown> = {};
    if (values.theme !== undefined) overrideInput.theme = values.theme;
    if (values.shape !== undefined) overrideInput.shape = values.shape;
    if (values.font !== undefined) overrideInput.font = values.font;
    if (values.mode !== undefined) overrideInput.output_mode = values.mode;
    if (values['no-fill-gaps']) overrideInput.fill_gaps = false;
    const override: ConfigOverride = parseOverride(overrideInput, 'command line');

    const result = generateCloud(doc, { seed: parseSeed(values.seed), override });
    const { stats } = result;

    log(
      `skill-cloud: ${stats.skillCount} skills · ${stats.theme} · ${stats.shape} · ` +
        `${stats.font} · ${stats.outputMode} · seed ${stats.seed}`,
    );
    log(
      `  placed ${stats.placedCount} primary + ${stats.fillerCount} rescued ` +
        `(${Math.round(stats.coverage * 100)}% of canvas covered)`,
    );
    if (stats.unplaced.length > 0) {
      log(
        `  warning: could not place ${stats.unplaced.length} skill(s): ` +
          stats.unplaced.map((word) => `${word.text} (level ${word.level})`).join(', '),
      );
    }

    if (values.stdout) {
      process.stdout.write(result.lightSvg);
      return 0;
    }

    const outDir = values['out-dir'];
    const lightPath = values.light ?? path.join(outDir, 'skill-cloud-light.svg');
    const darkPath = values.dark ?? path.join(outDir, 'skill-cloud-dark.svg');

    const lightStatus = writeIfChanged(lightPath, result.lightSvg);
    const darkStatus = writeIfChanged(darkPath, result.darkSvg);
    log(
      `  light ${lightPath} (${lightStatus}, ${formatBytes(Buffer.byteLength(result.lightSvg))})`,
    );
    log(`  dark  ${darkPath} (${darkStatus}, ${formatBytes(Buffer.byteLength(result.darkSvg))})`);

    if (values.preview) {
      const previewPath = path.join(outDir, 'preview.html');
      const previewStatus = writeIfChanged(
        previewPath,
        renderPreviewHtml(result, lightPath, darkPath, previewPath),
      );
      log(`  preview ${previewPath} (${previewStatus})`);
    }

    return 0;
  } catch (error) {
    if (error instanceof ConfigError) {
      log(`skill-cloud: ${error.message}`);
      return 1;
    }
    log(`skill-cloud: ${(error as Error).message}`);
    return 1;
  }
}
