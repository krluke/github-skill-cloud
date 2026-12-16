# github-skill-cloud

A dynamic SVG image API that generates proficiency-based typographic word clouds for GitHub profile READMEs. Embed a single URL in your `README.md` and get a real-time, auto-updating visual summary of your technical stack — no per-user GitHub Actions setup required.

## Features

- **One-URL integration**: works in GitHub Markdown via `<img>` / `<picture>`; switches between light and dark palettes automatically.
- **Dual-runtime portability**: built on Hono so the same codebase runs on Cloudflare Workers and Docker (Node.js/Bun on a MiniPC or VPS).
- **Hybrid skill sourcing**: aggregate languages and repository topics from the GitHub GraphQL API, specify skills manually in the URL, or combine both (`hybrid`).
- **CSP-safe typography**: all text is converted to SVG `<path>` outlines with `opentype.js`, so GitHub's font restrictions cannot break the layout.
- **Curated orthogonal layouts**: `rectangle` and `ellipse` silhouettes, horizontal-first hero words, 0°/±90° secondary words, WCAG-AA-tuned light and dark palettes.
- **Caching and resilience**: normalized-query caching, per-username GitHub data caching, multi-PAT rotation, and styled fallback SVGs instead of broken images.

## Quick Start

Requires Node.js 20 or newer.

### 1. Install and run locally

```bash
git clone https://github.com/krluke/github-skill-cloud.git
cd github-skill-cloud
npm install
npm run dev
```

The server listens on `http://localhost:3000` by default. Manual mode needs no GitHub token:

```bash
curl "http://localhost:3000/api?mode=manual&skills=TypeScript:10,React:9,Docker:7&scheme=dark"
```

Open `http://localhost:3000/api/preview` for an interactive playground that builds the URL and copies a README snippet.

### 2. Generate from GitHub data (optional)

Create one or more personal access tokens (classic or fine-grained with public read access) and pass them as a comma-separated list:

```bash
export GITHUB_TOKENS=ghp_token1,ghp_token2
```

```bash
curl "http://localhost:3000/api?username=octocat&mode=auto&theme=coral-navy&scheme=light"
```

Use `mode=hybrid` to override detected levels or add skills:

```bash
curl "http://localhost:3000/api?username=octocat&mode=hybrid&skills=Rust:9,TypeScript:10"
```

### 3. Embed in your profile README

```html
<p align="center">
  <picture>
    <source
      media="(prefers-color-scheme: dark)"
      srcset="https://skill-cloud.yourdomain.com/api?username=YOUR_USERNAME&theme=coral-navy&scheme=dark"
    />
    <source
      media="(prefers-color-scheme: light)"
      srcset="https://skill-cloud.yourdomain.com/api?username=YOUR_USERNAME&theme=coral-navy&scheme=light"
    />
    <img
      alt="GitHub Skill Cloud"
      src="https://skill-cloud.yourdomain.com/api?username=YOUR_USERNAME&theme=coral-navy&scheme=light"
      width="100%"
    />
  </picture>
</p>
```

## API

### `GET /api` (alias: `GET /api/cloud`)

Returns `Content-Type: image/svg+xml; charset=utf-8`. Successful responses are cacheable:

```
Cache-Control: public, max-age=14400, s-maxage=14400, stale-while-revalidate=86400
```

| Parameter | Default | Description |
| --- | --- | --- |
| `username` | — | GitHub username. Required for `auto` and `hybrid` modes. |
| `skills` | — | Manual skill list as `Name:Level` pairs, e.g. `TypeScript:10,React:9,Docker:7`. |
| `icons` | — | Per-skill Devicon icon variants as `Name:Variant` pairs, e.g. `React:original,TypeScript:plain`. `default` uses the skill's first Devicon icon variant. |
| `texts` | — | Per-skill Devicon wordmark variants as `Name:Variant` pairs, e.g. `React:original-wordmark`. `default` keeps the font-rendered skill name. |
| `mode` | `auto` | `auto` (GitHub only), `manual` (`skills` only), or `hybrid` (GitHub + `skills` overrides). |
| `theme` | `coral-navy` | `coral-navy`, `warm-earth`, `github-modern`, `ocean-teal`, or `monochrome`. |
| `scheme` | `light` | `light` or `dark`. |
| `shape` | `rectangle` | `rectangle` or `ellipse`. |
| `width` | `840` | Canvas width in px, `400–1200`. |
| `height` | `420` | Canvas height in px, `200–800`. |
| `font` | `condensed` | `condensed` (Roboto Condensed), `sans` (Inter), or `mono` (JetBrains Mono). |
| `topics` | `true` | Include repository topics alongside languages (`true`/`false`). |
| `forks` | `false` | Include forked repositories (`true`/`false`). |
| `seed` | `42` | PRNG seed for deterministic layouts; `0–4294967295`. |

Invalid parameters and upstream failures return a styled fallback SVG (`image/svg+xml`) with `Cache-Control: no-store, max-age=60` instead of JSON or a broken image:

- `400` invalid query parameters
- `404` GitHub user not found
- `422` no languages/topics found for the user
- `500` rendering failure (for example, characters outside Latin font coverage)
- `502` / `503` GitHub upstream failure, missing tokens, or exhausted rate limits

### `GET /health`

Returns JSON with runtime info, uptime, and the last-known GitHub quota:

```json
{
  "status": "ok",
  "runtime": "docker",
  "uptime": 45,
  "github": {
    "rateLimit": { "remaining": 4321, "limit": 5000, "resetAt": "2026-12-17T00:00:00.000Z" }
  }
}
```

`runtime` is `"docker"` for the Node/Bun entrypoint and `"workers"` for Cloudflare Workers. `rateLimit` is `null` until the first GitHub request.

### `GET /api/skills`

JSON helper used by the preview to populate skill boxes. Returns the aggregated skills and 1–10 proficiency levels for a GitHub username, using the same aggregation and cached repository data as `GET /api`:

```text
GET /api/skills?username=octocat&topics=true&forks=false
```

```json
{
  "username": "octocat",
  "skills": [
    { "name": "TypeScript", "level": 10, "category": "language" },
    { "name": "react", "level": 5, "category": "topic" }
  ]
}
```

Errors use JSON `{ "error": "...", "title": "..." }` with the same status codes as `/api` (`400`, `404`, `422`, `502`, `503`). GitHub lookups require `GITHUB_TOKENS`; without a token the endpoint returns `503` with setup guidance.

### `GET /api/preview`

A self-contained HTML playground for testing parameters and copying a `<picture>` / Markdown snippet. Skills are edited as skill boxes with an `X` remove button, skill name and level dropdowns, and **Icon** / **Text** checkboxes paired with image variant selectors populated from the [Devicon](https://devicon.dev/) icon set (`v2.18.0`). The skill name dropdown covers the full Devicon catalog (plus a few legacy labels such as `CI/CD`, `Machine Learning`, and `REST`) and accepts any custom skill in a URL. Each image selector defaults to **Default** and stays disabled and grayed out until its checkbox is enabled; skills without a Devicon wordmark only offer **Default** in the Text selector. Checked selections are serialized as `icons` / `texts` query parameters, preloaded when opening a preview URL, and rendered by the API as embedded Devicon SVG artwork (theme palette still applies to default text names). Use the `+` button to add a skill box, and the Seed field's **Random** button to explore layouts.

Entering a GitHub username automatically loads that user's detected skills and levels into the skill boxes. While in `manual` mode, typing a username switches the preview to `auto`; changing **Include repository topics** or **Include forked repositories** refreshes the boxes from GitHub. In `hybrid` mode, detected skills are merged with existing boxes while preserving manual levels as overrides. Editing a skill name/level, adding a box, or removing a box while in `auto` mode switches to `manual` so the visible boxes stay authoritative. Errors such as a missing `GITHUB_TOKENS` value or an unknown username appear in the status line under the username field.

## How It Works

### GitHub aggregation

A single GraphQL query fetches up to 100 owned repositories (newest first) with their top 10 languages by byte size and top 10 topics.

- **Languages** are summed across repositories and compressed with `ln(1 + totalBytes)` so generated or verbose languages do not dominate.
- **Topics** are counted by repository frequency and scaled into 35–80% of the strongest language weight, letting frameworks sit alongside mid-to-high languages.
- All weights are min-max normalized onto integer levels `1–10`.
- **Hybrid mode** merges explicit `skills` over auto-detected entries (case-insensitive replacement, or injected at the declared level).
- `topics` and `forks` filter the cached raw data at aggregation time.

### Layout and rendering

- Font sizes follow a power scale: `14 + (0.18*height - 14) * ((level - 1)/9)^1.6`.
- Words are sorted largest-first and packed with a canvas-free Axis-Aligned Bounding Box (AABB) spiral packer using a spatial hash grid; words at level ≥ 8 prefer horizontal orientation, lower levels use a 65:35 horizontal bias.
- Boundaries are enforced with a rectangle or ellipse mask with 16px padding; placed words keep a tight 2px gutter. Each skill is rendered exactly once—no duplicate or echo words are generated. If a skill does not fit at its computed size, it gets a single smaller fallback placement (11–16px) inside a compact halo around the primary cluster. The finished cloud is centered on the canvas, leaving intentional margins instead of forcing full-width coverage.
- Glyphs are parsed from bundled WOFF fonts once per isolate, cached by `(font, word)`, and emitted once as reusable `<path>` definitions referenced with `<use>`. Output is deterministic for a given query and seed.
- Selected Devicon icons and wordmarks are fetched from the pinned `v2.18.0` jsDelivr CDN, stripped of scripts/event handlers, id/class namespaced to avoid collisions, and embedded inline so the returned SVG stays self-contained. Their built-in SVG whitespace is trimmed to tight geometry bounds so padded logos and wordmarks don't render smaller than full-bleed icons at the same level. Artwork height uses the same level-driven size scale as text (14px at level 1 up to 18% of canvas height at level 10), so a level-10 image is about 5.4× taller than a level-1 image on a 420px canvas. Icon + Default text renders the icon next to the outlined skill name; missing CDN assets fall back to the plain text rendering.
- Palettes are checked by the test suite for WCAG contrast against `#ffffff` (light) and `#0d1117` (dark); muted palette entries were lightness-adjusted in the same hue where needed for AA compliance.

## Environment Variables

| Variable | Description |
| --- | --- |
| `GITHUB_TOKENS` | Comma-separated GitHub tokens for `auto`/`hybrid` modes. Rotated on rate limits and auth failures. |
| `PORT` | Port for the Node/Docker server (default `3000`). |
| `HOST` | Bind address for the Node/Docker server (default `0.0.0.0`). |

## Deployment

### Option A: Cloudflare Workers

```bash
npm run build
npx wrangler deploy
npx wrangler secret put GITHUB_TOKENS
```

`wrangler.toml` points at the self-contained bundle `dist/worker.js` (fonts are embedded during the build). Application caching uses the Workers Cache API at the edge. For heavier word clouds, enable Workers Paid if you approach the free-tier CPU limit.

### Option B: Docker (MiniPC / VPS) + Cloudflare Tunnel

```bash
docker compose up -d --build
```

The image is a multi-stage build running `dist/node.js` on Distroless Node 20 with an in-memory LRU cache (500 entries, 4-hour TTL). To expose it without opening router ports, create a Cloudflare Tunnel and run the optional sidecar:

```bash
TUNNEL_TOKEN=your-tunnel-token docker compose --profile tunnel up -d
```

Point the tunnel's public hostname at `http://app:3000`, and add a Cloudflare Cache Rule for `/api*` (4–12 hours) so the origin only handles cache misses.

### Caching layers

1. **HTTP/edge**: every successful SVG sends `Cache-Control: public, max-age=14400, s-maxage=14400, stale-while-revalidate=86400`, which GitHub's Camo proxy and Cloudflare's CDN honor.
2. **Application**: normalized query → SHA-256 cache key stored in Workers Cache API, optional Workers KV (`createKvCache`), or Node in-memory LRU.
3. **GitHub data**: raw repository data is cached per username for 4 hours independently of visual parameters, so light and dark requests trigger only one GitHub API call.

## Project Structure

```text
github-skill-cloud/
├── assets/fonts/                  # OFL-licensed WOFF fonts (Inter, Roboto Condensed, JetBrains Mono)
├── src/
│   ├── app.ts                     # Hono app, routes, validation, caching, fallback SVGs
│   ├── core.ts                    # Runtime-agnostic packing + rendering pipeline
│   ├── devicon.ts                 # Devicon catalog lookup, SVG parsing, and CDN asset provider
│   ├── devicon-data.ts            # Generated Devicon v2.18.0 variant metadata
│   ├── svg-bounds.ts              # Lightweight SVG geometry bounds for tight artwork normalization
│   ├── entrypoints/
│   │   ├── worker.ts              # Cloudflare Workers entrypoint (bundled fonts)
│   │   └── node.ts                # Docker / Node.js entrypoint
│   ├── adapters/
│   │   ├── cache.ts               # CacheProvider interface + LRU memory cache
│   │   ├── cache-workers.ts       # Workers Cache API + KV adapters
│   │   ├── font.ts                # Runtime-agnostic opentype.js font service
│   │   └── font-node.ts           # Node filesystem font loader
│   ├── config/
│   │   ├── query.ts               # Zod query parameter validation
│   │   ├── schema.ts              # skills.yml schema (shared with the CLI)
│   │   └── themes.ts              # Light/dark palettes + contrast helpers
│   ├── github/
│   │   ├── client.ts              # GraphQL client + PAT pool rotation
│   │   └── aggregator.ts          # Log-scaling, topic weighting, hybrid merge
│   ├── layout/
│   │   ├── packer.ts              # Canvas-free orthogonal AABB spiral packer
│   │   ├── prng.ts                # mulberry32 deterministic PRNG
│   │   └── scaler.ts              # Power-scale sizing
│   ├── render/
│   │   ├── svg-builder.ts         # Path/text SVG renderer
│   │   └── error-svg.ts           # Styled fallback SVG generator
│   ├── cli.ts / cli-run.ts        # Optional offline SVG generator
│   └── index.ts                   # Library API
├── tests/                         # Packer, renderer, aggregator, API, caching, CLI tests
├── Dockerfile
├── docker-compose.yml
├── wrangler.toml
└── package.json
```

## Development

```bash
npm run dev          # Node server with reload
npm run build        # Build CLI, library, Node entrypoint, and Workers bundle
npm start            # Run built Node server (dist/node.js)
npm test             # Vitest suite
npm run typecheck    # tsc --noEmit
npm run dev:worker   # Build and run locally with Wrangler
```

### Offline CLI (optional)

The original file-based generator is still available for generating local SVGs:

```bash
node dist/cli.js --config skills.yml --out-dir dist --preview
node dist/cli.js --config skills.yml --theme ocean-teal --shape ellipse --no-fill-gaps
```

Run `node dist/cli.js --help` for all flags.
