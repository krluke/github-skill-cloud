# Troubleshooting

Use this page to identify which part of the stack is failing: server configuration, GitHub data loading, the preview UI, the API response, the Cloudflare Worker runtime, or Docker.

## First: identify which server/runtime you are hitting

| Where you run                         | Default URL                                          | `/health` `runtime` | Where `GITHUB_TOKENS` comes from               |
| ------------------------------------- | ---------------------------------------------------- | ------------------- | ---------------------------------------------- |
| `npm run dev` / `npm start`           | `http://localhost:3000`                              | `docker`            | shell environment (`export GITHUB_TOKENS=...`) |
| `npm run dev:worker` / `wrangler dev` | `http://localhost:8787`                              | `workers`           | local `.dev.vars` file                         |
| Deployed Cloudflare Worker            | `https://github-skill-cloud.<subdomain>.workers.dev` | `workers`           | `wrangler secret put GITHUB_TOKENS`            |
| `docker compose up`                   | `http://localhost:3000` (or `PORT`)                  | `docker`            | `.env` passed by Compose                       |

Check with:

```bash
curl -s http://localhost:3000/health
curl -s http://localhost:8787/health
```

If the port responds with the wrong `runtime`, you are testing a different process than you think.

## Token and GitHub lookups

### `503`: `no GitHub token is configured (set GITHUB_TOKENS)`

The token is missing in the runtime handling the request.

- **Local Node:** `export GITHUB_TOKENS=ghp_...` in the same shell, then start `npm run dev`/`npm start`. The Node entrypoint does not automatically load `.env`.
- **Local Worker:** ensure `.dev.vars` exists in the project root with `GITHUB_TOKENS=...` and restart `wrangler dev`. `.env` is not used by Wrangler.
- **Deployed Worker:** run `npx wrangler secret put GITHUB_TOKENS` and paste the value. Local `.dev.vars` is not uploaded automatically.
- **Docker Compose:** set `GITHUB_TOKENS` in `.env`, then recreate/restart (`docker compose up -d --build`).

Manual mode still works without a token: `/api?mode=manual&skills=TypeScript:10,React:9`.

### `503`: auth failure / `Bad credentials`

The token may be expired, revoked, copied with extra characters, or missing required public read access. Re-copy it carefully (no quotes/spaces in `.dev.vars` or `.env`), create a replacement if needed, update the secret/env, and restart local processes.

### `503`: GitHub rate limit exhausted

A token reached its hourly quota. Wait until the reset time shown in the error, or configure multiple comma-separated tokens. Raw GitHub data is cached per username for 4 hours, and successful SVGs are cached, reducing repeat calls. `/health` shows the last-known quota.

### `404`: GitHub user not found

Check the username spelling. Usernames are matched case-insensitively by the app.

### `422`: No skills found

The user has no public languages or topics under the current filters. Try enabling `topics=true` (default) or `forks=true` in the URL or preview.

## Preview page

### The preview stays blank at first

This is intentional: a fresh preview starts with one empty skill box. Enter a GitHub username to load detected skills and levels automatically, or add a skill row with `+` and choose a skill name to build a manual list.

- With no username, the visible skill boxes are used as a manual list.
- With a username, detected GitHub skills load automatically into the boxes (and the generated URL uses `mode=auto`).

### Entering a username does not populate skill boxes

Look at the status line under the username field:

- `no GitHub token is configured...` → configure the token for the server you are actually browsing (see above) and restart it.
- `GitHub user not found` → check spelling.
- `Could not reach the skills endpoint` → the browser could not call `/api/skills` on the same origin; check that the server/Wrangler process is still running.
- If the status shows loaded skills but boxes look stale, verify you are on the same origin/port; the preview fetches `/api/skills` from its own origin.

The preview also auto-loads detected skills when opened with `?username=...` in the URL.

### Editing a skill box switches to a manual list

When a GitHub username is loaded, editing a skill name/level, removing a box, or adding a box marks the list as manually customized so your visible boxes remain the source of truth. The generated URL switches to `mode=manual` and keeps that fixed skill list. Change the username or toggle **Include repository topics** / **Include forked repositories** to reload detected GitHub skills and return to automatic mode.

### Icon or Text selectors are disabled / only show Default

- The image selector is disabled and grayed out until its **Icon** or **Text** checkbox is checked. That is intentional.
- **Text** only offers **Default** for skills with no Devicon wordmark; **Default** keeps the font-rendered skill name.
- An unsupported icon/text variant in a URL produces a `400` SVG error listing the available variants.

### No icons appear in the generated SVG

The server fetches Devicon SVGs from the pinned jsDelivr CDN. Check outbound network access from the Worker/Docker host, and check the Worker logs (`npx wrangler tail`) or container logs. Missing assets fall back to plain text rather than breaking the whole cloud; unsupported variant names are rejected with `400` instead.

## API error responses

`/api` deliberately returns a styled SVG error image (not JSON) so a README never shows a broken image. The SVG `<title>`, description, and visible message explain the problem. `/api/skills` returns JSON errors with the same status codes.

| Status | Typical message                                   | Fix                                                                                                                                                                     |
| ------ | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `400`  | `invalid query parameters`                        | Check `mode`, required `username`/`skills`, bounds (`size`/`width` 400–1200, `height` 200–800, `x`/`y` -50–50, `seed` 0–4294967295), and `icons`/`texts` variant names. |
| `404`  | `GitHub user not found`                           | Check username.                                                                                                                                                         |
| `422`  | `No skills found`                                 | Enable topics/forks or use manual mode.                                                                                                                                 |
| `429`  | `Too many requests`                               | Client rate limit exceeded. Wait for the `Retry-After` interval, or raise/disable the limits for your own deployment.                                                   |
| `500`  | `Render failed` / `does not cover`                | Skill names must use characters covered by the bundled Latin fonts; rename unsupported characters (for example CJK text) or use Latin labels.                           |
| `502`  | `GitHub request failed`                           | GitHub was unreachable or returned an upstream error; try again shortly.                                                                                                |
| `503`  | `GitHub is not configured` / `rate limit reached` | See token/rate-limit sections above.                                                                                                                                    |

Unknown `/api/...` paths return a `404` SVG error; other paths return plain text `Not found`.

### `429`: `Too many requests`

The app limits requests per client IP (default: 120 requests/minute generally, 30 GitHub lookups/minute for `auto`/`hybrid` and `/api/skills`). The response includes `Retry-After`.

- Wait and retry, or check whether a script is looping over unique URLs (identical images are cached).
- For your own deployment, override `RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW_SECONDS`, `AUTO_RATE_LIMIT_MAX`, and `AUTO_RATE_LIMIT_WINDOW_SECONDS`. Behind a reverse proxy, ensure the proxy forwards `X-Forwarded-For` or `CF-Connecting-IP` so clients do not all share one bucket.
- On Cloudflare Workers, per-IP limits use the native Rate Limiting API bindings configured in `wrangler.toml`, which work on `*.workers.dev` (per-location, approximate). To change them, edit the `[[ratelimits]]` limit/period values in `wrangler.toml` and redeploy. WAF rate-limiting rules require a custom domain attached to a Cloudflare zone and do not apply to `*.workers.dev`; see the [Cloudflare Workers guide](cloudflare-workers.md#protect-the-worker-from-abuse).

## Cloudflare Workers

### `wrangler dev` doesn't pick up my changes

`wrangler.toml` points at the prebuilt `dist/worker.js`. Run `npm run build` after editing `src/`, or restart `npm run dev:worker` (which builds first). Restart Wrangler after editing `.dev.vars`.

### `wrangler deploy` fails or deploys old code

- Run `npx wrangler login` and check `npx wrangler whoami`.
- Run `npm run build` before `npx wrangler deploy` (or use `npm run deploy:worker`, which does both).
- If you belong to multiple Cloudflare accounts, pass `--account-id <id>` or set `CLOUDFLARE_ACCOUNT_ID`.
- If you see a missing `dist/worker.js` error, run `npm run build` from the repository root.

### The deployed Worker returns CPU/time-limit errors

`wrangler dev` runs locally without Cloudflare's production CPU enforcement. Real requests render glyphs with `opentype.js`; very large clouds or cold starts can hit free-plan CPU limits (often logged as `1102`). Check `npx wrangler tail`, test with fewer skills/smaller canvas, or enable Workers Paid for higher limits.

### Logs

- Local `wrangler dev`: logs appear in its terminal.
- Deployed Worker: run `npx wrangler tail` and make requests; `[observability]` is enabled in `wrangler.toml`.
- Cloudflare dashboard: **Workers & Pages → github-skill-cloud → Logs**.

### Cleaning up a temporary Worker

```bash
npx wrangler delete github-skill-cloud
```

## Docker

### Port already in use

Change `PORT` in `.env` (for example `PORT=3100`) and run `docker compose up -d --build`. Open the app at `http://localhost:3100/api/preview`.

### Container starts then exits / build fails

Check logs:

```bash
docker compose logs -f app
docker compose up --build
```

Make sure the build context contains `src/`, `assets/`, `package.json`, `package-lock.json`, `tsconfig.json`, and `tsup.config.ts` (the repository root should be the Compose working directory).

### Token/env change not reflected

Environment variables are applied when the container is created. After editing `.env`, recreate it:

```bash
docker compose up -d --force-recreate
```

### Preview works from inside the host but not remotely

Compose publishes port `3000` on `0.0.0.0` by default. Check host firewall rules or use the [Cloudflare Tunnel option](docker.md#4-optional-expose-through-cloudflare-tunnel). Do not expose your `.env` file or Docker socket.

## Local development

```bash
node -v                 # must be >= 22.19 (required by the pinned Wrangler CLI)
npm install
npm test
npm run test:coverage
npm run typecheck
npm run lint
npm run format:check
npm run build
```

If `npm run dev:worker` cannot find Wrangler, run `npm install` (Wrangler is a dev dependency) or `npm install -D wrangler@latest`.
