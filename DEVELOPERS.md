# Developer README

This document contains the technical details for developers and operators working on `github-skill-cloud`. For the project overview, usage instructions, and example images, see [README.md](README.md).

## Contents

- [Local setup and deployment](#local-setup-and-deployment)
- [Architecture overview](#architecture-overview)
- [Modes](#modes)
- [API reference](#api-reference)
  - [`GET /api` (alias: `GET /api/cloud`)](#get-api-alias-get-apicloud)
  - [`GET /health`](#get-health)
  - [`GET /api/skills`](#get-apiskills)
  - [`GET /api/preview`](#get-apipreview)
- [Technical specifications](#technical-specifications)
  - [GitHub aggregation](#github-aggregation)
  - [Layout and rendering](#layout-and-rendering)
  - [Caching layers](#caching-layers)
  - [Rate limiting and abuse protection](#rate-limiting-and-abuse-protection)
  - [Environment variables](#environment-variables)
- [Development](#development)
- [Deployment internals](#deployment-internals)
- [Project structure](#project-structure)
- [Related guides](#related-guides)

## Local setup and deployment

Requires Node.js `22.19` or newer (required by the pinned Wrangler CLI).

### Run locally with Node

```bash
npm install
npm run dev
```

The server listens on `http://localhost:3000`. Open `http://localhost:3000/api/preview` for the interactive playground.

Manual mode needs no GitHub token:

```bash
curl "http://localhost:3000/api?mode=manual&skills=TypeScript:10,React:9,Docker:7&scheme=dark"
```

To load skills from GitHub usernames locally, export a server-side token before starting the server (see [GitHub tokens](docs/github-tokens.md)):

```bash
export GITHUB_TOKENS=ghp_your_token_here
npm run dev
```

### Cloudflare Workers

```bash
npx wrangler login
npm run dev:worker     # build + local Workers runtime on http://localhost:8787
npm run deploy:worker  # build + deploy to Cloudflare
npx wrangler secret put GITHUB_TOKENS
```

For local Wrangler testing, copy `.dev.vars.example` to `.dev.vars` and add your token. Production uses an encrypted Wrangler secret; local `.dev.vars` values are not uploaded.

Pushing to `main` also deploys automatically through `.github/workflows/deploy-worker.yml` after lint, formatting, typecheck, coverage tests, and build pass. Configure the GitHub repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` once; see the full [Cloudflare Workers guide](docs/cloudflare-workers.md#automatic-deployment-from-github).

### Docker

```bash
cp .env.example .env   # set GITHUB_TOKENS in .env
docker compose up -d --build
curl http://localhost:3000/health
```

The Docker image runs `dist/node.js` on Distroless Node 22 and uses an in-memory LRU cache. See the full [Docker guide](docs/docker.md) for Compose, VPS, and optional Cloudflare Tunnel setup.

## Architecture overview

The API is a Hono app shared between two entrypoints:

- **Node / Docker:** `src/entrypoints/node.ts` serves the app with `@hono/node-server`, loads WOFF fonts from disk, and uses an in-memory LRU cache.
- **Cloudflare Workers:** `src/entrypoints/worker.ts` imports the WOFF fonts as binary modules, bundles a self-contained Worker (`dist/worker.js`), and uses the Workers Cache API.

The rendering core (`src/core.ts`) and layout/aggregator helpers are runtime-agnostic. The request handler (`src/app.ts`) validates queries with Zod, loads GitHub data when needed, fetches selected Devicon assets, renders the SVG, and returns either an SVG or a styled SVG error fallback.

## Modes

| Mode     | Required parameters  | Behavior                                                                                                                  |
| -------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `manual` | `skills`             | Render only the supplied `Name:Level` list. No GitHub token needed.                                                       |
| `auto`   | `username`           | Aggregate the user's public repository languages and topics into levels `1–10`. Requires server-side `GITHUB_TOKENS`.     |
| `hybrid` | `username`, `skills` | Start from GitHub detected skills, then replace matching names or add new skills from `skills`. Requires `GITHUB_TOKENS`. |

## API reference

### `GET /api` (alias: `GET /api/cloud`)

Returns `Content-Type: image/svg+xml; charset=utf-8`. Successful responses are cacheable:

```text
Cache-Control: public, max-age=14400, s-maxage=14400, stale-while-revalidate=86400
```

| Parameter    | Default      | Description                                                                                                                                                                                                          |
| ------------ | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `username`   | —            | GitHub username. Required for `auto` and `hybrid` modes.                                                                                                                                                             |
| `skills`     | —            | Manual skill list as `Name:Level` pairs, e.g. `TypeScript:10,React:9,Docker:7`.                                                                                                                                      |
| `icons`      | —            | Per-skill Devicon icon variants as `Name:Variant` pairs, e.g. `React:original,TypeScript:plain`. `default` uses the skill's first Devicon icon variant.                                                              |
| `texts`      | —            | Per-skill Devicon wordmark variants as `Name:Variant` pairs, e.g. `React:original-wordmark`. `default` keeps the font-rendered skill name.                                                                           |
| `textColors` | —            | Per-skill custom colors for Default (font-rendered) text as `Name:Color` pairs, e.g. `React:#ff6b5b,TypeScript:0a8`. Accepts 3- or 6-digit hex colors with an optional `#`; ignored when a wordmark variant is used. |
| `mode`       | `auto`       | `auto` (GitHub only), `manual` (`skills` only), or `hybrid` (GitHub + `skills` overrides).                                                                                                                           |
| `theme`      | `coral-navy` | `coral-navy`, `warm-earth`, `github-modern`, `ocean-teal`, or `monochrome`.                                                                                                                                          |
| `scheme`     | `light`      | `light` or `dark`.                                                                                                                                                                                                   |
| `shape`      | `rectangle`  | `rectangle` or `ellipse`.                                                                                                                                                                                            |
| `size`       | `840`        | Combined canvas size: sets width (`400–1200`) and height to `size / 2` (fixed 2:1 ratio). Takes precedence over `width`/`height`.                                                                                    |
| `x`          | `0`          | Horizontal cloud offset from center as a percentage of canvas width, `-50` to `50`.                                                                                                                                  |
| `y`          | `0`          | Vertical cloud offset from center as a percentage of canvas height, `-50` to `50`.                                                                                                                                   |
| `width`      | `840`        | Legacy canvas width in px (`400–1200`) when `size` is omitted.                                                                                                                                                       |
| `height`     | `420`        | Legacy canvas height in px (`200–800`) when `size` is omitted.                                                                                                                                                       |
| `font`       | `condensed`  | `condensed` (Roboto Condensed), `sans` (Inter), or `mono` (JetBrains Mono).                                                                                                                                          |
| `topics`     | `true`       | Include repository topics alongside languages (`true`/`false`).                                                                                                                                                      |
| `forks`      | `false`      | Include forked repositories (`true`/`false`).                                                                                                                                                                        |
| `seed`       | `42`         | PRNG seed for deterministic layouts; `0–4294967295`.                                                                                                                                                                 |

Invalid parameters and upstream failures return a styled fallback SVG (`image/svg+xml`) with `Cache-Control: no-store, max-age=60` instead of JSON or a broken image. The fallback contains a human-readable message and title:

- `400` invalid query parameters
- `404` GitHub user not found
- `422` no languages/topics found for the user
- `500` rendering failure (for example, characters outside Latin font coverage)
- `502` / `503` GitHub upstream failure, missing tokens, or exhausted GitHub rate limits
- `429` client rate limit exceeded; includes a `Retry-After` header

Unknown `/api/...` paths return a `404` SVG error; other unknown paths return plain text `Not found`.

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

`runtime` is `"docker"` for the Node entrypoint and `"workers"` for Cloudflare Workers. `rateLimit` is `null` until the first GitHub request. Response header: `Cache-Control: no-store`.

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

Errors use JSON `{ "error": "...", "title": "..." }` with the same status codes as `/api` (`400`, `404`, `422`, `429`, `502`, `503`). The response is `Cache-Control: no-store`. GitHub lookups require `GITHUB_TOKENS`; without a token the endpoint returns `503` with setup guidance. See [GitHub tokens](docs/github-tokens.md).

### `GET /api/preview`

A self-contained HTML playground for testing parameters and copying a `<picture>` / Markdown snippet. The rendered cloud is shown inside a mock GitHub profile README section with a `Skills` heading, divider line, and bordered card, styled for both light and dark schemes. It is served with `Cache-Control: no-store`.

Skill boxes contain:

- An `X` remove button, a skill-name dropdown, and a level dropdown (`1–10`).
- An **Icon** checkbox plus icon variant selector and a **Text** checkbox plus wordmark selector, populated from Devicon `v2.18.0`. Selectors default to **Default**, start disabled/grayed, and enable only when their checkbox is checked. Skills without a wordmark only offer **Default** for Text.
- A color picker next to the **Text** checkbox (14px square, matching the checkbox), enabled when Default text is rendered. Choosing a color marks it as customized; custom colors are serialized as `textColors` and ignored when a wordmark variant is selected.

The skill dropdown covers the full Devicon catalog plus `CI/CD`, `Machine Learning`, and `REST`; custom names in a preview URL are added as options. Checked selections are serialized as `icons` / `texts` query parameters and preloaded when opening a preview URL.

The preview has no Mode selector. Width and height are combined into a single **Size** slider (`400–1200`, fixed 2:1 canvas ratio) with a live dimension readout; **X position** and **Y position** sliders shift the cloud by `-50%` to `50%` of the canvas dimensions from the center. Range readouts update while dragging, while the preview image refreshes on the final `change` event. Without a username, skill boxes are treated as a manual list. Entering a GitHub username automatically calls `/api/skills` and fills the boxes with detected skills and levels; changing topics or forks refreshes them. While the boxes match the loaded GitHub data, generated URLs use `mode=auto`. Editing a skill name/level, adding a box, or removing a box marks the list as manually customized and switches generated URLs to `mode=manual`; changing the username or toggling topics/forks reloads GitHub data and returns to automatic mode. Icon/Text/color selections are preserved for matching skills and sent in all preview modes. Loading progress and errors (missing `GITHUB_TOKENS`, unknown user, etc.) appear in the status line under the username field.

## Technical specifications

### GitHub aggregation

A single GraphQL query fetches up to 100 public owned repositories (newest first) with their top 10 languages by byte size and top 10 topics. The query explicitly requests `privacy: PUBLIC` so private repository data is never exposed, even if an administrator supplies a token with broader scopes.

- **Languages** are summed across repositories and compressed with `ln(1 + totalBytes)` so generated or verbose languages do not dominate.
- **Topics** are counted by repository frequency and scaled into 35–80% of the strongest language weight, letting frameworks sit alongside mid-to-high languages.
- All weights are min-max normalized onto integer levels `1–10`.
- **Hybrid mode** merges explicit `skills` over auto-detected entries (case-insensitive replacement, or injected at the declared level).
- `topics` and `forks` filter the cached raw data at aggregation time.
- Multiple tokens are supported via comma-separated `GITHUB_TOKENS`; the client rotates on rate limits and auth failures.

### Layout and rendering

- Font sizes follow a power scale: `14 + (0.18*height - 14) * ((level - 1)/9)^1.6`.
- Words are sorted largest-first and packed with a canvas-free Axis-Aligned Bounding Box (AABB) spiral packer using a spatial hash grid; words at level ≥ 8 prefer horizontal orientation, lower levels use a 65:35 horizontal bias.
- Boundaries are enforced with a rectangle or ellipse mask with 16px padding; placed words keep a tight 2px gutter. Each skill is rendered exactly once—no duplicate or echo words are generated. If a skill does not fit at its computed size, it gets a single smaller fallback placement (11–16px) inside a compact halo around the primary cluster. The finished cloud is centered on the canvas, leaving intentional margins instead of forcing full-width coverage.
- Glyphs are parsed from bundled WOFF fonts once per isolate, cached by `(font, word)`, and emitted once as reusable `<path>` definitions referenced with `<use>`. Output is deterministic for a given query and seed.
- Selected Devicon icons and wordmarks are fetched from the pinned `v2.18.0` jsDelivr CDN, stripped of scripts/event handlers, id/class namespaced to avoid collisions, and embedded inline so the returned SVG stays self-contained. Their built-in SVG whitespace is trimmed to tight geometry bounds so padded logos and wordmarks don't render smaller than full-bleed icons at the same level. Artwork height uses the same level-driven size scale as text (`14px` at level 1 up to `18%` of canvas height at level 10), so a level-10 image is about `5.4×` taller than a level-1 image on a `420px` canvas. Icon + Default text renders the icon next to the outlined skill name; missing CDN assets fall back to the plain text rendering.
- Bundled fonts (Inter, Roboto Condensed, JetBrains Mono) are subset to Latin; unsupported characters produce a render error (`500`).
- Palettes are checked by the test suite for WCAG contrast against `#ffffff` (light) and `#0d1117` (dark); muted palette entries were lightness-adjusted in the same hue where needed for AA compliance.

### Caching layers

1. **HTTP/edge:** every successful SVG sends `Cache-Control: public, max-age=14400, s-maxage=14400, stale-while-revalidate=86400`, which GitHub's Camo proxy and Cloudflare's CDN honor.
2. **Application:** normalized query → SHA-256 cache key stored in Workers Cache API, optional Workers KV (`createKvCache`), or Node in-memory LRU.
3. **GitHub data:** raw repository data is cached per username for 4 hours independently of visual parameters, so light and dark requests trigger only one GitHub API call.

### Rate limiting and abuse protection

The app applies fixed-window rate limits per client IP (using `cf-connecting-ip`, `x-forwarded-for`, or `x-real-ip` when present) before parsing expensive requests:

- **General limit:** 120 requests per 60 seconds for `/api`, `/api/cloud`, and `/api/skills`. Over the limit returns `429` with `Retry-After`.
- **GitHub lookup limit:** an additional 30 requests per 60 seconds for `auto`/`hybrid` modes and `/api/skills`, protecting GitHub tokens and upstream quota.

In Node/Docker the limiter is an in-process memory map (resets on restart). In Workers, the app uses the native Cloudflare Rate Limiting API bindings `RATE_LIMIT` (120/60s) and `AUTO_RATE_LIMIT` (30/60s) declared in `wrangler.toml`; these work on `*.workers.dev` and are approximate per Cloudflare location. If a binding is missing or throws, the app falls back to a Cache API limiter (best-effort per edge location). Limits can be overridden per deployment with `RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW_SECONDS`, `AUTO_RATE_LIMIT_MAX`, and `AUTO_RATE_LIMIT_WINDOW_SECONDS`; on Workers, setting an override for a scope uses the Cache API fallback limiter so the custom policy is honored. WAF rate-limiting rules require a custom domain on a Cloudflare zone and do not apply to `*.workers.dev`; for strict global limits, Cloudflare recommends Durable Objects. See the [Cloudflare Workers guide](docs/cloudflare-workers.md#protect-the-worker-from-abuse).

CPU cost is also bounded in the application itself: manual queries accept at most 50 skills (`MAX_QUERY_SKILLS`), aggregated GitHub results are capped at 50 skills, skill names are limited to 48 characters, canvas dimensions are bounded (`size`/`width` 400–1200, `height` 200–800, cloud offsets `x`/`y` -50–50), and SVG/GitHub responses are cached for 4 hours. Unsupported or oversized requests fail cheaply with `400`; repeated renders hit the cache. Cloudflare Workers still enforce the platform CPU limit; see [Troubleshooting](docs/troubleshooting.md#the-deployed-worker-returns-cputime-limit-errors).

### Environment variables

| Variable                         | Used by               | Description                                                                                                                                                                                                                                                                                            |
| -------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GITHUB_TOKENS`                  | Node, Docker, Workers | Comma-separated GitHub tokens for `auto`/`hybrid` modes. Rotated on rate limits and auth failures. Local Node reads it from the shell environment; Docker Compose reads `.env`; local Workers reads `.dev.vars`; deployed Workers reads a Wrangler secret. See [GitHub tokens](docs/github-tokens.md). |
| `PORT`                           | Node / Docker         | Listening port (default `3000`). Ignored by Workers; use `wrangler dev --port` locally instead.                                                                                                                                                                                                        |
| `HOST`                           | Node / Docker         | Bind address (default `0.0.0.0`). Ignored by Workers.                                                                                                                                                                                                                                                  |
| `RATE_LIMIT_MAX`                 | Node, Docker, Workers | General requests allowed per client IP per window (default `120`). Positive integer; invalid values fall back to the default. On Workers, setting an override uses the Cache API fallback limiter instead of the `RATE_LIMIT` binding.                                                                 |
| `RATE_LIMIT_WINDOW_SECONDS`      | Node, Docker, Workers | General rate-limit window in seconds (default `60`). On Workers, setting an override uses the Cache API fallback limiter instead of the `RATE_LIMIT` binding.                                                                                                                                          |
| `AUTO_RATE_LIMIT_MAX`            | Node, Docker, Workers | GitHub-backed `auto`/`hybrid` and `/api/skills` requests allowed per client IP per window (default `30`). On Workers, setting an override uses the Cache API fallback limiter instead of the `AUTO_RATE_LIMIT` binding.                                                                                |
| `AUTO_RATE_LIMIT_WINDOW_SECONDS` | Node, Docker, Workers | GitHub-backed rate-limit window in seconds (default `60`). On Workers, setting an override uses the Cache API fallback limiter instead of the `AUTO_RATE_LIMIT` binding.                                                                                                                               |

## Development

See [Local setup and deployment](#local-setup-and-deployment) for prerequisites and first-time startup.

```bash
npm run dev            # Node server with reload (port 3000)
npm run build          # Build CLI, library, Node entrypoint, and Workers bundle
npm start              # Run built Node server (dist/node.js)
npm test               # Vitest suite
npm run test:coverage  # Vitest with V8 coverage and thresholds
npm run typecheck      # tsc --noEmit
npm run lint           # ESLint (typescript-eslint flat config)
npm run format         # Prettier write
npm run format:check   # Prettier check (CI)
npm run check          # lint + format:check + typecheck + test
npm run dev:worker     # Build and run locally with Wrangler (port 8787)
npm run deploy:worker  # Build and deploy to Cloudflare Workers
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the contribution workflow and [SECURITY.md](SECURITY.md) for private vulnerability reporting. Dependabot is configured in `.github/dependabot.yml` for npm and GitHub Actions updates.

`npm run build` produces:

- `dist/cli.js` — offline CLI
- `dist/index.js` — library API
- `dist/node.js` — Node/Docker entrypoint
- `dist/worker.js` — self-contained Cloudflare Worker bundle with embedded fonts

Run `npm run build` before `npm start` or `wrangler deploy`.

### Offline CLI (optional)

The original file-based generator is still available for generating local SVGs:

```bash
npm run build
node dist/cli.js --config skills.yml --out-dir dist --preview
node dist/cli.js --config skills.yml --theme ocean-teal --shape ellipse --no-fill-gaps
```

Run `node dist/cli.js --help` for all flags.

## Deployment internals

- **Cloudflare Workers:** `wrangler.toml` points at `dist/worker.js` with `compatibility_date = "2026-01-01"`, `[observability] enabled = true`, and native Rate Limiting API bindings `RATE_LIMIT` / `AUTO_RATE_LIMIT` that work on `*.workers.dev`. Local secrets come from `.dev.vars`; production secrets use `npx wrangler secret put GITHUB_TOKENS`. Optional rate-limit overrides can be set as Worker vars/secrets (`RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW_SECONDS`, `AUTO_RATE_LIMIT_MAX`, `AUTO_RATE_LIMIT_WINDOW_SECONDS`). Pushes to `main` deploy through GitHub Actions (`.github/workflows/deploy-worker.yml`) using the repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`; pull requests only run lint/format/typecheck/coverage/build. See the [Cloudflare Workers guide](docs/cloudflare-workers.md#protect-the-worker-from-abuse) and [automatic deployment](docs/cloudflare-workers.md#automatic-deployment-from-github).
- **Docker:** `Dockerfile` is a multi-stage build using `node:22-alpine` to build and `gcr.io/distroless/nodejs22-debian12` to run `dist/node.js` as a non-interactive Node process. `docker-compose.yml` publishes `${PORT:-3000}` and passes `GITHUB_TOKENS` from `.env`. The Node cache is a 500-entry in-memory LRU; it resets on restart. See the [Docker guide](docs/docker.md).
- **Templates:** `.env.example` documents Node/Docker variables; `.dev.vars.example` documents local Workers secrets.

## Project structure

```text
github-skill-cloud/
├── assets/fonts/                  # OFL-licensed WOFF fonts (Inter, Roboto Condensed, JetBrains Mono)
├── .github/
│   ├── ISSUE_TEMPLATE/            # Bug report / feature request forms
│   ├── workflows/
│   │   └── deploy-worker.yml      # Lint/format/test on PRs; build + deploy Worker on main
│   ├── dependabot.yml             # Weekly npm and GitHub Actions updates
│   └── PULL_REQUEST_TEMPLATE.md
├── docs/
│   ├── examples/                  # PNG example images used in the main README
│   ├── github-tokens.md           # Token creation and server-side configuration
│   ├── cloudflare-workers.md      # Wrangler local testing, deployment, and abuse protection
│   ├── docker.md                  # Docker Compose / VPS / Tunnel guide
│   └── troubleshooting.md         # Common problems and fixes
├── src/
│   ├── app.ts                     # Hono app wiring, routes, request handler, caching, rate limits
│   ├── core.ts                    # Runtime-agnostic packing + rendering pipeline
│   ├── devicon.ts                 # Devicon catalog lookup, SVG parsing, and CDN asset provider
│   ├── devicon-data.ts            # Generated Devicon v2.18.0 variant metadata
│   ├── svg-bounds.ts              # Lightweight SVG geometry bounds for tight artwork normalization
│   ├── http/
│   │   ├── constants.ts           # SVG content type and cache-control headers
│   │   ├── responses.ts           # Styled SVG and JSON error responses
│   │   ├── cache-key.ts           # Canonical query serialization and cache key hashing
│   │   └── client-ip.ts           # Client IP extraction from proxy headers
│   ├── preview/
│   │   ├── page.ts                # Self-contained preview HTML page and browser script
│   │   └── rows.ts                # Preview skill row markup and asset option helpers
│   ├── skills/
│   │   └── query-assets.ts        # Query icon/text selections and Devicon asset loading
│   ├── entrypoints/
│   │   ├── worker.ts              # Cloudflare Workers entrypoint (bundled fonts)
│   │   └── node.ts                # Docker / Node.js entrypoint
│   ├── adapters/
│   │   ├── cache.ts               # CacheProvider interface + LRU memory cache
│   │   ├── cache-workers.ts       # Workers Cache API + KV adapters
│   │   ├── font.ts                # Runtime-agnostic opentype.js font service
│   │   ├── font-node.ts           # Node filesystem font loader
│   │   └── rate-limit.ts          # Memory, Cache API, and Workers Rate Limiting binding adapters
│   ├── config/
│   │   ├── query.ts               # Zod query parameter validation
│   │   ├── schema.ts              # skills.yml schema (shared with the CLI)
│   │   └── themes.ts              # Light/dark palettes + contrast helpers
│   ├── github/
│   │   ├── client.ts              # GraphQL client + PAT pool rotation
│   │   ├── repo-loader.ts         # Cached repo loading, token resolution, error mapping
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
├── tests/                         # Packer, renderer, aggregator, API, caching, rate-limit, CLI tests
├── .dev.vars.example              # Local Workers secret template (copy to .dev.vars)
├── .env.example                   # Docker Compose / Node environment template
├── CONTRIBUTING.md                # Development workflow and PR guidelines
├── SECURITY.md                    # Vulnerability reporting policy
├── THIRD_PARTY_NOTICES.md         # Devicon MIT license, font OFL notes, trademark disclaimer
├── LICENSE                        # Project MIT license
├── DEVELOPERS.md                  # This developer guide
├── eslint.config.js               # ESLint flat config
├── .prettierrc.json               # Prettier config
├── vitest.config.ts               # Test and coverage thresholds
├── Dockerfile
├── docker-compose.yml
├── wrangler.toml
└── package.json
```

## Related guides

- [GitHub tokens](docs/github-tokens.md)
- [Cloudflare Workers guide](docs/cloudflare-workers.md)
- [Docker guide](docs/docker.md)
- [Troubleshooting](docs/troubleshooting.md)
- [Contributing](CONTRIBUTING.md)
- [Security policy](SECURITY.md)
- [Third-party notices](THIRD_PARTY_NOTICES.md)
- [License](LICENSE)
- [Main README](README.md)
