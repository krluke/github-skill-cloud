# Cloudflare Workers guide

The repository already includes the Worker entrypoint (`src/entrypoints/worker.ts`) and `wrangler.toml`, so you do not need to create a Worker from scratch. `wrangler.toml` points at the generated bundle `dist/worker.js`; the build embeds the three WOFF fonts and bundles the Hono app for Workers.

## Prerequisites

- Node.js 22.19 or newer (`node -v`); Wrangler 4.174 requires this version
- A Cloudflare account
- A GitHub token for testing GitHub username loading (see [GitHub tokens](github-tokens.md)); a token is not needed for manual-mode tests
- `wrangler` is already listed in `devDependencies`; `npm install` installs it locally

If you are reading an older checkout without Wrangler listed, add it with `npm install -D wrangler@latest` and check that it supports the `compatibility_date` in `wrangler.toml`.

## 1. Install and build

From the repository root:

```bash
npm install
npm test
npm run build
ls -lh dist/worker.js
```

`npm run build` creates `dist/node.js` for Docker/Node and `dist/worker.js` for Cloudflare Workers. Run it again whenever you change files under `src/`.

## 2. Test locally with the Workers runtime

### Add a local secret

Copy the template and set your token:

```bash
cp .dev.vars.example .dev.vars
```

Edit `.dev.vars`:

```dotenv
GITHUB_TOKENS=ghp_your_token_here
```

For multiple tokens, use a comma-separated list. `.dev.vars` is ignored by git; never commit it. Do not wrap the value in quotes. You can skip the token only if you plan to test manual mode; username loading will show a `503` “no GitHub token is configured” message until a token is present.

### Start Wrangler

```bash
npm run dev:worker
```

This runs `npm run build && wrangler dev`. Wrangler starts the local Workers runtime (workerd/Miniflare) and normally prints:

```text
Ready on http://localhost:8787
```

Keep that terminal open. If port `8787` is already in use, run Wrangler directly with another port:

```bash
npm run build
npx wrangler dev --port 8788
```

After editing source files, run `npm run build` again (or restart `npm run dev:worker`). Wrangler should reload the updated bundle; restart it if it doesn't. Restart `wrangler dev` after changing `.dev.vars`.

### Smoke-test the local Worker

Open a second terminal.

**Confirm the Workers runtime is active:**

```bash
curl -s http://localhost:8787/health
```

The response should include `"runtime":"workers"`. If it says `"docker"`, you are hitting the Node server (usually port `3000`) instead of Wrangler.

**Test manual mode and caching:**

```bash
curl -i "http://localhost:8787/api?mode=manual&skills=TypeScript:10,React:9,Docker:7&scheme=dark"
curl -i "http://localhost:8787/api?mode=manual&skills=TypeScript:10,React:9,Docker:7" | grep -i x-cache
curl -i "http://localhost:8787/api?mode=manual&skills=TypeScript:10,React:9,Docker:7" | grep -i x-cache
```

Expected headers include `Content-Type: image/svg+xml; charset=utf-8` and repeated identical queries normally show `X-Cache: HIT`. Save an SVG if you want to inspect it:

```bash
curl -s "http://localhost:8787/api?mode=manual&skills=TypeScript:10,React:9,Docker:7" \
  -o /tmp/skill-cloud.svg
```

**Test the interactive preview:** open `http://localhost:8787/api/preview` in a browser. Enter a GitHub username — skill boxes should populate with detected skills and levels. Check **Icon** / **Text**, change topics/forks, and copy the snippet.

**Test GitHub JSON lookup:**

```bash
curl -s "http://localhost:8787/api/skills?username=octocat"
```

If this returns `503`, check `.dev.vars` and restart `wrangler dev`.

**Test GitHub SVG and Devicon artwork:**

```bash
curl -s "http://localhost:8787/api?mode=auto&username=octocat&scheme=light" \
  -o /tmp/octocat-cloud.svg
curl -s "http://localhost:8787/api?mode=manual&skills=React:9,TypeScript:10&icons=React:original,TypeScript:plain&texts=React:original-wordmark" \
  -o /tmp/icon-cloud.svg
```

Outbound requests to the GitHub GraphQL API and jsDelivr Devicon CDN work from Workers without extra bindings.

## 3. Deploy to Cloudflare Workers

### Log in and check the account

```bash
npx wrangler login
npx wrangler whoami
```

`wrangler login` opens a browser for authorization. If you have multiple Cloudflare accounts, select the right account or pass `--account-id <id>` (or set `CLOUDFLARE_ACCOUNT_ID`) on deploy/secret commands.

### Deploy

```bash
npm run deploy:worker
```

This runs `npm run build && wrangler deploy`. `wrangler.toml` sets the Worker name `github-skill-cloud`, entrypoint `dist/worker.js`, `compatibility_date`, and observability. Wrangler prints the deployed URL, for example:

```text
https://github-skill-cloud.<your-subdomain>.workers.dev
```

The first deploy may ask you to register a `workers.dev` subdomain if you don't have one. If no `workers.dev` URL appears, enable it in **Workers & Pages → github-skill-cloud → Settings → Domains & Routes** or add `workers_dev = true` to `wrangler.toml` and redeploy.

### Set the production secret

Local `.dev.vars` values are not uploaded. Set the production secret:

```bash
npx wrangler secret put GITHUB_TOKENS
```

Paste the token or comma-separated list when prompted. Verify only the secret name is shown:

```bash
npx wrangler secret list
```

Never put `GITHUB_TOKENS` in `wrangler.toml` or commit it. When rotating an expired token, run `wrangler secret put GITHUB_TOKENS` again.

### Test the deployed Worker

```bash
export BASE="https://github-skill-cloud.<your-subdomain>.workers.dev"

curl -s "$BASE/health"
curl -s "$BASE/api/skills?username=octocat"
curl -i "$BASE/api?mode=manual&skills=TypeScript:10,React:9,Docker:7"
curl -s "$BASE/api?mode=auto&username=octocat&scheme=light" -o /tmp/deployed-cloud.svg
```

Open `$BASE/api/preview` in a browser to test the playground against production.

Stream live logs while testing:

```bash
npx wrangler tail
```

Keep `wrangler tail` running in one terminal and load the preview or issue curl requests in another to see request logs and errors. The `[observability]` setting in `wrangler.toml` is already enabled.

### Automatic deployment from GitHub

The repository includes `.github/workflows/deploy-worker.yml`. Every push to `main` runs lint, formatting check, typecheck, tests with coverage, build, and then `wrangler deploy`. Pull requests run the checks and build without deploying. You can also run the workflow manually from **Actions → Test and deploy Worker → Run workflow**.

One-time setup in the GitHub repository:

1. Create a Cloudflare API token at **Cloudflare Dashboard → My Profile → API Tokens → Create Token** using the **Edit Cloudflare Workers** template (scoped to your account). Add any restrictions you need; the workflow only needs permission to deploy Workers for this account.
2. Copy your Cloudflare Account ID from **Workers & Pages** (shown in the account sidebar / dashboard URL).
3. In GitHub, open **Settings → Secrets and variables → Actions → New repository secret** and add:
   - `CLOUDFLARE_API_TOKEN` — the API token value.
   - `CLOUDFLARE_ACCOUNT_ID` — your Cloudflare account ID.
4. Push a commit to `main` (or run the workflow manually). The Run summary shows the deploy log and URL.

The Worker secret `GITHUB_TOKENS` is stored in Cloudflare, not in GitHub. Normal code deployments keep it intact; update it separately with `npx wrangler secret put GITHUB_TOKENS` only when rotating the token. If you add the workflow before configuring the two GitHub secrets, the first deploy step fails; add the secrets and re-run the workflow from the Actions tab.

### Protect the Worker from abuse

The Worker enforces per-IP rate limits (120 requests/minute generally, 30 GitHub lookups/minute for `auto`/`hybrid` and `/api/skills`) and returns `429` with `Retry-After`.

On Cloudflare Workers, this uses Cloudflare's **native Rate Limiting API binding**, configured in `wrangler.toml`:

```toml
[[ratelimits]]
name = "RATE_LIMIT"
namespace_id = "8404201"
  [ratelimits.simple]
  limit = 120
  period = 60

[[ratelimits]]
name = "AUTO_RATE_LIMIT"
namespace_id = "8404202"
  [ratelimits.simple]
  limit = 30
  period = 60
```

This works on `*.workers.dev` without a custom domain. The bindings deploy with `wrangler deploy` (or a push to `main`). Cloudflare enforces these limits approximately per Cloudflare location, and counts are eventually consistent. `namespace_id` values must be positive integers unique within your Cloudflare account; change them if another Worker already uses the same IDs.

Notes:

- To change the Worker-native thresholds, edit the `limit`/`period` values in `wrangler.toml` and redeploy (`period` must be `10` or `60`).
- `RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW_SECONDS`, `AUTO_RATE_LIMIT_MAX`, and `AUTO_RATE_LIMIT_WINDOW_SECONDS` can override limits via Worker vars/secrets. When any override is set for a scope, the app uses its Cache API fallback limiter so the custom policy is honored.
- If the binding is missing or errors, the app falls back to a Cache API limiter (best-effort per edge location).
- **Cloudflare WAF rate-limiting rules require a custom domain attached to a Cloudflare zone; they do not apply to `*.workers.dev`.** If you later add a custom domain, you can optionally add a WAF rate-limiting rule as an extra layer. For a strict global limit across locations, Cloudflare recommends Durable Objects (see the [Workers Rate Limiting docs](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)).

### Optional: custom domain

1. Add the domain to Cloudflare.
2. Open **Workers & Pages → github-skill-cloud → Settings → Domains & Routes**.
3. Choose **Add Custom Domain**, enter a hostname such as `skill-cloud.yourdomain.com`, and wait for DNS/certificate setup.
4. Use `https://skill-cloud.yourdomain.com` as `$BASE` and in the README embed snippet.
5. With a custom domain, you can optionally add zone-level **Security → WAF → Rate limiting rules** or **Cache Rules** for extra protection; these do not apply to the `workers.dev` hostname.

## Workers notes

- **CPU limits:** Local `wrangler dev` does not enforce Cloudflare's production CPU limits. Test deployed with small and larger clouds. The app bounds work to at most 50 skills per render and cached responses absorb repeat traffic; the Workers Rate Limiting binding also caps request volume. If `wrangler tail` shows CPU/time-limit errors (`1102` or similar), reduce skill count/size or enable Workers Paid for higher limits.
- **Rate limiting:** App-level limits return `429` with `Retry-After`. The Worker prefers the native Rate Limiting API bindings (`RATE_LIMIT` / `AUTO_RATE_LIMIT`), which work on `*.workers.dev` and are approximate per Cloudflare location; the Cache API limiter is only a fallback or used when `RATE_LIMIT_*` env overrides are set.
- **Caching:** The Worker uses the Workers Cache API (`caches.default`) for query and GitHub-data caching, with a 4-hour TTL. `GET /api/preview` and error responses are intentionally `no-store`.
- **Secrets:** `.dev.vars` is local only; `wrangler secret put` is production only. Never commit either value.
- **Before deploying code changes:** run `npm run build` (or use `npm run deploy:worker`, which builds first). Re-running `wrangler secret put` is only needed when the token changes.
- **Cleanup:** A temporary test Worker can be removed with:
  ```bash
  npx wrangler delete github-skill-cloud
  ```
- More help: [Troubleshooting](troubleshooting.md).
