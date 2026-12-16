# github-skill-cloud

A GitHub Action that generates proficiency-based SVG word clouds for your GitHub profile README.

## Features

- **Proficiency-based sizing**: Scale skills by level (`1–10`) defined in a simple `skills.yml`.
- **Light & Dark mode**: Automatically outputs both themes for GitHub's `<picture>` tag.
- **Zero font breakage**: Converts text to SVG `<path> ` outlines to bypass GitHub CSP font restrictions.
- **Orthogonal layouts & themes**: Supports `rectangle` and `ellipse` shapes with curated color palettes.

## Quick Start

### 1. Install and build

Requires Node.js 20 or newer.

```bash
git clone https://github.com/krluke/github-skill-cloud.git
cd github-skill-cloud
npm install
npm run build
```

### 2. Describe your skills

Create a `skills.yml` in the root of your repository (a ready-to-edit example ships with the project):

```yaml
config:
  theme: coral-navy # coral-navy | warm-earth | github-modern | ocean-teal | monochrome
  shape: rectangle # rectangle | ellipse
  width: 840
  height: 420
  font: condensed # sans | condensed | mono | mixed
  fill_gaps: true # add small echo words when there are few skills
  output_mode: path # path (outlined glyphs) | text (lightweight)

skills:
  - name: TypeScript
    level: 10
    category: language
  - name: React
    level: 9
    category: frontend
  - name: Docker
    level: 7
    category: infra
```

- `level` runs from `1` to `10`; higher levels render larger and closer to the center.
- `category` is optional.
- Every key under `config` is optional and falls back to the defaults shown above.

### 3. Generate the SVGs

```bash
node dist/cli.js --config skills.yml --out-dir dist --preview
```

This writes:

- `dist/skill-cloud-light.svg` — palette tuned for light backgrounds (`#ffffff`)
- `dist/skill-cloud-dark.svg` — palette tuned for dark backgrounds (`#0d1117`)
- `dist/preview.html` — a local page showing both modes side by side (open it in a browser)

`npm run preview` does the same after a build, using the bundled `skills.yml`.

Layout is deterministic: re-running with the same config and seed produces byte-identical files, and unchanged files are not rewritten.

### 4. Embed in your GitHub profile README

```html
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./dist/skill-cloud-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./dist/skill-cloud-light.svg" />
    <img alt="My Skills Word Cloud" src="./dist/skill-cloud-light.svg" width="100%" />
  </picture>
</p>
```

### Common options

| Flag | Default | Description |
| --- | --- | --- |
| `-c, --config <path>` | `skills.yml` | Skill definition file (`.yml`, `.yaml`, or `.json`) |
| `-o, --out-dir <dir>` | `dist` | Directory for generated files |
| `--light <path>` / `--dark <path>` | `<out-dir>/skill-cloud-{light,dark}.svg` | Explicit output paths |
| `--seed <int>` | `42` | Layout seed; change it for a different arrangement |
| `--theme <name>` | from config | Override the theme for one run |
| `--shape <name>` | from config | `rectangle` or `ellipse` |
| `--font <name>` | from config | `sans`, `condensed`, `mono`, or `mixed` |
| `--mode <name>` | from config | `path` (font-safe outlines) or `text` (smaller file) |
| `--no-fill-gaps` | off | Do not add small echo words to fill empty space |
| `--preview` | off | Also write `<out-dir>/preview.html` |
| `--stdout` | off | Print the light-mode SVG to stdout without writing files |

Run `node dist/cli.js --help` for the full usage text.
