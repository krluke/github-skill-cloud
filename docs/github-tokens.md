# GitHub tokens

## Who creates the token?

For a shared deployment, the **server administrator** creates and stores the token. Individual profile README owners only supply their GitHub username in the URL or preview; they do not need a token and should never be asked to paste one into a browser page.

The token identifies the server to GitHub's GraphQL API. It is not tied to the username being viewed, and any valid token can read public data for any public GitHub user.

For local development you are both the administrator and the user, so you need to create a token yourself to test `auto`/`hybrid` modes and preview username loading. Manual mode (`?mode=manual&skills=...`) works without a token.

## What the token needs

This app only requests public repository metadata (names, languages, topics, and rate-limit status). Create a **minimal, read-only token** and never grant write or private-repository access.

### Recommended: Classic token with no scopes

1. Open **GitHub → Settings → Developer settings → Personal access tokens → Tokens (classic)**.
2. Click **Generate new token → Generate new token (classic)**.
3. Give it a descriptive note such as `github-skill-cloud`.
4. Choose an expiration you can rotate (for example 90 days or 1 year).
5. **Leave every scope unchecked.** Do not select `repo`, `public_repo`, `read:user`, `user`, or `workflow`. A Classic token with no scopes can read public information, which is all this app needs.
6. Generate the token and copy the value (`ghp_...`).

Do not grant `repo`: it would allow access to private repositories, which this public SVG service does not need.

### Alternative: fine-grained token

If your account or organization prefers fine-grained tokens:

1. Open **Settings → Developer settings → Personal access tokens → Fine-grained tokens**.
2. Choose your personal account as the resource owner.
3. Under **Repository access**, choose **Public repositories (read-only)** — not “All repositories”.
4. Leave **Permissions** empty (no additional account or repository permissions). Public read-only access is included by default.
5. Set an expiration, generate the token, and copy the value (`github_pat_...`).

Fine-grained tokens must be able to call the GraphQL API for the account being used. If a fine-grained token fails while a Classic token works, switch to a Classic token with no scopes.

## Multiple tokens

`GITHUB_TOKENS` accepts a comma-separated list:

```text
ghp_token1,ghp_token2
```

The server rotates through tokens on rate limits and auth failures. Each token has its own 5,000 points/hour GitHub quota. You do not need multiple tokens for local testing.

## Where to configure the token

Never commit a token or put it in the browser, README snippet, `wrangler.toml`, or a Docker image. `.gitignore` excludes `.dev.vars`, `.env`, and `.env.*`.

### Local Node server (`npm run dev`)

The Node entrypoint reads `process.env.GITHUB_TOKENS`; it does not automatically load `.env`. Export it in the shell:

```bash
export GITHUB_TOKENS=ghp_your_token_here
npm run dev
```

For the built server:

```bash
npm run build
export GITHUB_TOKENS=ghp_your_token_here
npm start
```

### Local Cloudflare Worker (`npm run dev:worker` / `wrangler dev`)

Create `.dev.vars` in the project root (template: `.dev.vars.example`):

```bash
cp .dev.vars.example .dev.vars
```

Edit `.dev.vars`:

```dotenv
GITHUB_TOKENS=ghp_your_token_here
```

Wrangler reads `.dev.vars` automatically for local development. Restart `wrangler dev` after changing it. This local file is not uploaded when you deploy.

### Deployed Cloudflare Worker

Deploy first, then add the encrypted production secret:

```bash
npx wrangler secret put GITHUB_TOKENS
```

Paste the token or comma-separated list when prompted. Verify the secret name exists (the value stays hidden):

```bash
npx wrangler secret list
```

Local `.dev.vars` values are not copied to production; set the production secret separately. To rotate, run `wrangler secret put GITHUB_TOKENS` again with the new value.

### Docker Compose

Copy the example environment file and fill in the token:

```bash
cp .env.example .env
```

```dotenv
GITHUB_TOKENS=ghp_your_token_here
PORT=3000
```

`docker compose` reads `.env` automatically from the project root and passes it into the container. Restart the service after changing it:

```bash
docker compose up -d --build
```

## Verify the setup

With the server running:

```bash
curl "http://localhost:3000/api/skills?username=octocat"
```

For a local Worker, use port `8787` instead of `3000`:

```bash
curl "http://localhost:8787/api/skills?username=octocat"
```

A successful response is JSON containing `username` and a `skills` array. Then open `/api/preview`, enter a username, and confirm the skill boxes populate.

You can also check rate-limit state after a request:

```bash
curl "http://localhost:3000/health"
```

`github.rateLimit` is `null` until the first GitHub request, then reports the remaining quota for the last-used token.

## Common token errors

| Message / symptom                                              | Likely cause                                                             | Fix                                                                                                                                                                              |
| -------------------------------------------------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `no GitHub token is configured (set GITHUB_TOKENS)` (`503`)    | Token is missing in the runtime you are testing.                         | Set it in the right place: shell for Node, `.dev.vars` for local Workers, `wrangler secret put` for deployed Workers, `.env` for Docker. Restart the server after local changes. |
| `Bad credentials` / auth failures (`503`)                      | Token was copied incorrectly, was revoked, or expired.                   | Re-copy the token, remove accidental spaces/quotes in local env files, or create a replacement and update the secret.                                                            |
| `GitHub API rate limit exhausted` (`503`)                      | One token hit its hourly quota.                                          | Wait for the reset time (shown in the error) or configure multiple comma-separated tokens. Requests are cached for 4 hours per username to reduce usage.                         |
| GitHub username works in `curl` but not in the browser preview | Preview is talking to a different server/runtime than your curl command. | Check the port (`8787` for Wrangler, `3000` for Node) and open the preview on the same origin whose `/api/skills` works.                                                         |
