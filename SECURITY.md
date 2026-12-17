# Security Policy

## Supported versions

Security fixes are applied to the latest `main` branch of this repository.

## Reporting a vulnerability

Please **do not open a public issue** for security-sensitive reports.

Use GitHub's private vulnerability reporting:

1. Open the repository's **Security** tab.
2. Choose **Advisories → Report a vulnerability**.
3. Describe the issue, affected endpoint or file, reproduction steps, and potential impact.

Alternatively, contact the maintainer privately through the email listed on their GitHub profile.

Please include only the minimum information needed to reproduce the problem. Do not include real GitHub tokens or other secrets in reports, issues, or pull requests.

## Scope

Useful reports include:

- credential or token leakage;
- cross-site scripting or SVG injection through user-controlled skill names, usernames, or query parameters;
- bypasses of query validation, cache isolation, or rate limiting;
- denial-of-service issues that are cheap to trigger and disable the hosted service;
- supply-chain or workflow misconfiguration.

## Hosted service tokens

`GITHUB_TOKENS` is configured only through server-side secrets:

- Node/Docker: environment variables or `.env`
- Local Workers: `.dev.vars`
- Deployed Workers: Wrangler secrets

If you believe a token was exposed, revoke it immediately in GitHub and rotate the deployment secret.
