# Docker guide

The repository builds a small Node image (`dist/node.js` on Distroless Node 22) with an in-memory LRU cache. It is intended for a MiniPC, VPS, or local Docker testing. For serverless edge hosting, use the [Cloudflare Workers guide](cloudflare-workers.md) instead.

## Prerequisites

- Docker with the Compose plugin (`docker compose version`)
- Optional: a GitHub token for `auto`/`hybrid` modes and preview username loading (see [GitHub tokens](github-tokens.md)); manual mode works without one

## 1. Configure environment variables

Copy the example file and edit it:

```bash
cp .env.example .env
```

Set your token in `.env`:

```dotenv
GITHUB_TOKENS=ghp_your_token_here
PORT=3000
```

- Multiple tokens can be supplied as `ghp_token1,ghp_token2`; the server rotates through them on rate limits.
- `.env` is ignored by git; never commit it.
- `PORT` changes both the published Compose port and the container listening port (`${PORT:-3000}`). Default is `3000`.
- Optional rate limits: `RATE_LIMIT_MAX`, `RATE_LIMIT_WINDOW_SECONDS`, `AUTO_RATE_LIMIT_MAX`, and `AUTO_RATE_LIMIT_WINDOW_SECONDS` (defaults: 120/minute general, 30/minute GitHub lookups). Pass them in the container environment if you want to override the defaults.
- `.env` is read by Docker Compose for variable substitution; the container receives `GITHUB_TOKENS` and `PORT` as environment variables.

If you only want to test manual mode, leaving `GITHUB_TOKENS=` empty is fine; username loading in the preview will show a `503` explanatory error.

## 2. Build and start

```bash
docker compose up -d --build
docker compose logs -f app
```

The first build installs dependencies, runs `npm run build` inside the build stage, prunes dev dependencies, and copies the result into the Distroless runtime image. The app listens on `http://localhost:${PORT:-3000}`.

Stop with `Ctrl+C` on logs, then:

```bash
docker compose down
```

## 3. Verify the running container

**Confirm the Docker/Node runtime is active:**

```bash
curl -s http://localhost:3000/health
```

The response should include `"runtime":"docker"` and `"status":"ok"`.

**Test manual mode:**

```bash
curl -i "http://localhost:3000/api?mode=manual&skills=TypeScript:10,React:9,Docker:7&scheme=dark"
```

Expected header: `Content-Type: image/svg+xml; charset=utf-8`.

**Test GitHub data loading:**

```bash
curl -s "http://localhost:3000/api/skills?username=octocat"
curl -s "http://localhost:3000/api?mode=auto&username=octocat&scheme=light" \
  -o /tmp/octocat-cloud.svg
```

**Test the interactive preview:** open `http://localhost:3000/api/preview` in a browser. Enter a GitHub username to populate the skill boxes, try Icon/Text assets, and copy the README snippet.

If `curl` works but the browser preview doesn't, make sure you are using port `3000` (Node/Docker) rather than `8787` (local Wrangler).

## 4. Optional: expose through Cloudflare Tunnel

Docker Compose includes an optional `cloudflared` sidecar profile, so you don't need to open router ports. First create a tunnel in the Cloudflare dashboard and set `TUNNEL_TOKEN` in `.env` (or pass it in the shell), then start the profile:

```bash
docker compose --profile tunnel up -d
```

In the Cloudflare Tunnel configuration, point the public hostname at:

```text
http://app:3000
```

Then add a Cloudflare Cache Rule for `/api*` with an edge TTL around 4–12 hours so the origin only handles cache misses. The app also sends its own `Cache-Control` header.

## 5. Update the deployment

After pulling code changes:

```bash
git pull
docker compose up -d --build
docker compose logs -f app
```

If you changed `.env` (for example, rotated a token), `docker compose up -d --force-recreate` recreates the container with the new environment.

## Notes and limits

- **Cache resets on restart:** the Node image uses an in-memory LRU cache (500 entries, 4-hour TTL), so each container instance has its own cache. If you run multiple replicas behind a load balancer, each warms independently; Workers or Workers KV is better for globally shared cache.
- **Rate limits are per process:** the Docker/Node rate limiter is an in-memory fixed-window map per client IP. It resets on restart and is not shared across replicas; put a reverse proxy or Cloudflare rate-limiting rule in front if you need global enforcement.
- **Tokens stay out of the image:** tokens are supplied via environment at runtime, never baked into the Dockerfile or image layers.
- **Do not publish `.env`:** `.dockerignore` and `.gitignore` exclude local secrets. Copy deployments should provision env vars through your orchestrator or host secrets.
- **Troubleshooting:** see [Troubleshooting](troubleshooting.md) for port conflicts, token errors, and build failures.
