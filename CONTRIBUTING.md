# Contributing

Thanks for considering a contribution! This project is a small TypeScript service, so the workflow is intentionally lightweight.

## Development setup

Requires Node.js 22.19 or newer.

```bash
npm install
npm run dev          # Node server on http://localhost:3000
npm test             # Vitest suite
npm run typecheck
npm run lint
npm run format:check
```

To run the Cloudflare Worker locally:

```bash
cp .dev.vars.example .dev.vars   # add GITHUB_TOKENS if testing auto/hybrid mode
npm run dev:worker
```

## Before opening a pull request

Run the full check suite:

```bash
npm run check
```

This runs lint, formatting check, typecheck, and tests. If you changed formatting, run:

```bash
npm run format
```

If you changed rendering or layout behavior, also run:

```bash
npm run build
npm run test:coverage
```

## Guidelines

- Keep rendering and layout logic runtime-agnostic; browser/Node/Workers-specific code belongs in `src/adapters/` or `src/entrypoints/`.
- Add or update tests for behavior changes.
- Update `README.md` or `DEVELOPERS.md` when changing public parameters, routes, environment variables, or deployment steps.
- Never commit `.env`, `.dev.vars`, tokens, or generated `dist/` files.
- Keep pull requests focused; split unrelated refactors and features when practical.

## Commit messages

Short imperative messages are preferred. The existing history uses prefixes such as `Add:`, `Fix:`, and `Refactor:`.

## License

By contributing, you agree that your contributions are licensed under the MIT License in [LICENSE](LICENSE).
