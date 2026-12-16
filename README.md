# github-skill-cloud

A dynamic SVG image API that generates proficiency-based typographic word clouds for GitHub profile READMEs. Embed a single URL in your `README.md` and get a real-time, auto-updating visual summary of your technical stack — no per-user GitHub Actions setup required.

Deploy once on Cloudflare Workers or Docker, then anyone can embed a cloud for their GitHub username (or a manual skill list) without installing anything or creating a token.

## Who is this for?

- **Profile README owners:** embed a URL in your README. You do not need a GitHub token or a server account — just replace `YOUR_USERNAME` in the snippet below.
- **Server administrators / self-hosters:** deploy the Worker or Docker container and configure `GITHUB_TOKENS` so GitHub username lookups work for all visitors. See [GitHub tokens](docs/github-tokens.md).
- **Local experimenters:** run the Node server or local Wrangler runtime, then use the interactive preview to design a cloud and copy the snippet.

## Documentation

| Guide | What it covers |
| --- | --- |
| [GitHub tokens](docs/github-tokens.md) | Why the administrator configures tokens, how to create a minimal Classic or fine-grained token, and where to store it locally, on Workers, and in Docker. |
| [Cloudflare Workers guide](docs/cloudflare-workers.md) | Local Wrangler testing, `.dev.vars`, deployment, production secrets, logs, custom domains, and Workers limits. |
| [Docker guide](docs/docker.md) | Docker Compose setup, `.env`, verification commands, VPS deployment, and the optional Cloudflare Tunnel. |
| [Troubleshooting](docs/troubleshooting.md) | Common errors from the preview, API, token setup, Workers, and Docker, with concrete fixes. |

## Quick Start

Requires Node.js 22.19 or newer (Node 22 LTS or 24 recommended; Wrangler requires this version).

### 1. Run locally and open the preview

```bash
git clone https://github.com/krluke/github-skill-cloud.git
cd github-skill-cloud
npm install
npm run dev
```

The Node server listens on `http://localhost:3000`. Open the interactive playground:

```text
http://localhost:3000/api/preview
```

Manual mode works without any GitHub token:

```bash
curl "http://localhost:3000/api?mode=manual&skills=TypeScript:10,React:9,Docker:7&scheme=dark"
```

### 2. Load skills from a GitHub username

This needs a server-side token. Create one using the [token guide](docs/github-tokens.md), then for local Node development:

```bash
export GITHUB_TOKENS=ghp_token1,ghp_token2
npm run dev
```

```bash
curl "http://localhost:3000/api/skills?username=octocat"
curl "http://localhost:3000/api?mode=auto&username=octocat&theme=coral-navy&scheme=light"
```

Use `mode=hybrid` to override detected levels or add skills:

```bash
curl "http://localhost:3000/api?mode=hybrid&username=octocat&skills=Rust:9,TypeScript:10"
```

### 3. Embed in your profile README

Replace `https://skill-cloud.yourdomain.com` with your deployed Worker URL (`https://github-skill-cloud.<your-subdomain>.workers.dev`), custom domain, or Docker hostname:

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

## Deploy

| Target | Quick commands | Full guide |
| --- | --- | --- |
| **Cloudflare Workers** | `npx wrangler login`<br>`npm run deploy:worker`<br>`npx wrangler secret put GITHUB_TOKENS` | [Cloudflare Workers guide](docs/cloudflare-workers.md) |
| **Docker / VPS** | `cp .env.example .env` (set `GITHUB_TOKENS`)<br>`docker compose up -d --build` | [Docker guide](docs/docker.md) |

Always set tokens as server-side secrets/environment variables. Never put them in `wrangler.toml`, README files, browser code, or committed `.env` files.

## Using the preview

The preview is a self-contained HTML playground that builds the API URL and copies a `<picture>` / Markdown snippet. Start it with `npm run dev` (Node, port `3000`) or `npm run dev:worker` (local Workers runtime, port `8787`), then open `/api/preview`.

- **Blank start:** the skills section begins with one empty row. Use `+` to add more skill boxes and `X` to remove a row.
- **Skill boxes:** each row has a skill name dropdown, proficiency level (`1–10`), and **Icon** / **Text** checkboxes paired with image variant selectors populated from the [Devicon](https://devicon.dev/) icon set (`v2.18.0`).
- **Skill names:** the dropdown covers the full Devicon catalog plus a few legacy labels (`CI/CD`, `Machine Learning`, `REST`). Custom skill names from an opened URL are kept as options too.
- **Icon / Text assets:** each image selector defaults to **Default** and stays disabled and grayed out until its checkbox is enabled. **Text** only offers **Default** when that skill has no Devicon wordmark. Checked selections are serialized as `icons` / `texts` query parameters and preloaded when opening a preview URL.
- **GitHub username loading:** typing a GitHub username automatically fetches detected skills and levels and fills the skill boxes. While in `manual` mode, entering a username switches the preview to `auto`. Changing **Include repository topics** or **Include forked repositories** refreshes the boxes from GitHub.
- **Modes:** `manual` uses only the visible boxes; `auto` uses the GitHub user's detected skills; `hybrid` merges detected skills with existing boxes while preserving manual levels as overrides. Editing a skill name/level, adding a box, or removing a box while in `auto` switches to `manual` so the visible boxes stay authoritative.
- **Feedback:** loading progress and errors (such as a missing server-side `GITHUB_TOKENS` value or an unknown username) appear in the status line under the username field. Manual mode works even when no token is configured.
- **Layout and snippet:** the Seed field's **Random** button explores deterministic layouts, and **Copy README snippet** copies a light/dark `<picture>` plus Markdown image snippet.

## API

### Modes

| Mode | Required parameters | Behavior |
| --- | --- | --- |
| `manual` | `skills` | Render only the supplied `Name:Level` list. No GitHub token needed. |
| `auto` | `username` | Aggregate the user's public repository languages and topics into levels `1–10`. Requires server-side `GITHUB_TOKENS`. |
| `hybrid` | `username`, `skills` | Start from GitHub detected skills, then replace matching names or add new skills from `skills`. Requires `GITHUB_TOKENS`. |

### `GET /api` (alias: `GET /api/cloud`)

Returns `Content-Type: image/svg+xml; charset=utf-8`. Successful responses are cacheable:

```text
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

Invalid parameters and upstream failures return a styled fallback SVG (`image/svg+xml`) with `Cache-Control: no-store, max-age=60` instead of JSON or a broken image. The fallback contains a human-readable message and title:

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

`runtime` is `"docker"` for the Node/Bun entrypoint and `"workers"` for Cloudflare Workers. `rateLimit` is `null` until the first GitHub request. Use this endpoint to confirm which runtime you are actually testing.

### `GET /api/skills`

JSON helper used by the preview to populate skill boxes. Returns the aggregated skills and `1–10` proficiency levels for a GitHub username, using the same aggregation and cached repository data as `GET /api`:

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

Errors use JSON `{ "error": "...", "title": "..." }` with the same status codes as `/api` (`400`, `404`, `422`, `502`, `503`). GitHub lookups require `GITHUB_TOKENS`; without a token the endpoint returns `503` with setup guidance. See [GitHub tokens](docs/github-tokens.md).

### `GET /api/preview`

A self-contained HTML playground for testing parameters and copying a `<picture>` / Markdown snippet. See [Using the preview](#using-the-preview) for the full behavior, including skill boxes, Icon/Text selectors, and username auto-loading.

## Environment Variables

| Variable | Used by | Description |
| --- | --- | --- |
| `GITHUB_TOKENS` | Node, Docker, Workers | Comma-separated GitHub tokens for `auto`/`hybrid` modes. Rotated on rate limits and auth failures. Local Node reads it from the shell environment; Docker Compose reads `.env`; local Workers reads `.dev.vars`; deployed Workers reads a Wrangler secret. See [GitHub tokens](docs/github-tokens.md). |
| `PORT` | Node / Docker | Listening port (default `3000`). Ignored by Workers; use `wrangler dev --port` locally instead. |
| `HOST` | Node / Docker | Bind address (default `0.0.0.0`). Ignored by Workers. |

## Deployment

### Option A: Cloudflare Workers

```bash
npm install
npx wrangler login
npm run dev:worker     # build + local Workers runtime on http://localhost:8787
npm run deploy:worker  # build + deploy to Cloudflare
npx wrangler secret put GITHUB_TOKENS
```

`wrangler.toml` points at the self-contained bundle `dist/worker.js` (fonts are embedded during the build). Application caching uses the Workers Cache API at the edge. For heavier word clouds, enable Workers Paid if you approach the free-tier CPU limit.

See the [Cloudflare Workers guide](docs/cloudflare-workers.md) for local `.dev.vars` setup, verification commands, logs, custom domains, and troubleshooting.

### Option B: Docker (MiniPC / VPS) + Cloudflare Tunnel

```bash
cp .env.example .env   # set GITHUB_TOKENS in .env
docker compose up -d --build
curl http://localhost:3000/health
```

The image is a multi-stage build running `dist/node.js` on Distroless Node 22 with an in-memory LRU cache (500 entries, 4-hour TTL). To expose it without opening router ports, create a Cloudflare Tunnel and run the optional sidecar:

```bash
TUNNEL_TOKEN=your-tunnel-token docker compose --profile tunnel up -d
```

Point the tunnel's public hostname at `http://app:3000`, and add a Cloudflare Cache Rule for `/api*` (4–12 hours) so the origin only handles cache misses.

See the [Docker guide](docs/docker.md) for first-time setup, updates, and troubleshooting.

### Caching layers

1. **HTTP/edge**: every successful SVG sends `Cache-Control: public, max-age=14400, s-maxage=14400, stale-while-revalidate=86400`, which GitHub's Camo proxy and Cloudflare's CDN honor.
2. **Application**: normalized query → SHA-256 cache key stored in Workers Cache API, optional Workers KV (`createKvCache`), or Node in-memory LRU.
3. **GitHub data**: raw repository data is cached per username for 4 hours independently of visual parameters, so light and dark requests trigger only one GitHub API call.

## How It Works

### GitHub aggregation

A single GraphQL query fetches up to 100 public owned repositories (newest first) with their top 10 languages by byte size and top 10 topics. The query explicitly requests public repositories so private repository data is never exposed, even if an administrator supplies a token with broader scopes.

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

## Development

```bash
npm run dev          # Node server with reload (port 3000)
npm run build        # Build CLI, library, Node entrypoint, and Workers bundle
npm start            # Run built Node server (dist/node.js)
npm test             # Vitest suite
npm run typecheck    # tsc --noEmit
npm run dev:worker   # Build and run locally with Wrangler (port 8787)
npm run deploy:worker  # Build and deploy to Cloudflare Workers
```

`wrangler` is a dev dependency, so `npm install` installs the CLI used by the Worker scripts. Run `npm run build` before `npm start` or `wrangler deploy`.

### Offline CLI (optional)

The original file-based generator is still available for generating local SVGs:

```bash
npm run build
node dist/cli.js --config skills.yml --out-dir dist --preview
node dist/cli.js --config skills.yml --theme ocean-teal --shape ellipse --no-fill-gaps
```

Run `node dist/cli.js --help` for all flags.

## Project Structure

```text
github-skill-cloud/
├── assets/fonts/                  # OFL-licensed WOFF fonts (Inter, Roboto Condensed, JetBrains Mono)
├── docs/
│   ├── github-tokens.md           # Token creation and server-side configuration
│   ├── cloudflare-workers.md      # Wrangler local testing and deployment guide
│   ├── docker.md                  # Docker Compose / VPS / Tunnel guide
│   └── troubleshooting.md         # Common problems and fixes
├── src/
│   ├── app.ts                     # Hono app, routes, validation, caching, preview UI, fallback SVGs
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
├── .dev.vars.example              # Local Workers secret template (copy to .dev.vars)
├── .env.example                   # Docker Compose / Node environment template
├── Dockerfile
├── docker-compose.yml
├── wrangler.toml
└── package.json
```
