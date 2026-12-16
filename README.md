# github-skill-cloud

Turn a GitHub username or a manual skills list into a dynamic, proficiency-based word cloud for your GitHub profile README.

The API returns a self-contained SVG image. Embed one URL in your `README.md` and update your skills automatically; no per-user GitHub Actions or token setup is required for profile owners.

![Light theme example](docs/examples/light.png)

## Overview

- **Automatic or manual skills:** detect languages and repository topics from a GitHub user, list skills manually with `1–10` proficiency levels, or combine both (`hybrid`).
- **README-ready:** works as a plain SVG image and supports automatic light/dark switching with `<picture>`.
- **Visual options:** choose from multiple themes, rectangle or ellipse layouts, three bundled fonts, and optional Devicon icons or wordmarks.
- **Deploy anywhere:** runs on Cloudflare Workers or Docker.
- **Interactive preview:** use `/api/preview` to build skill boxes, load levels from a GitHub username, choose icon/text variants, and copy the README snippet.

## Examples

| Light | Dark |
| --- | --- |
| ![Light theme example](docs/examples/light.png) | ![Dark theme example](docs/examples/dark.png) |

![Icons and wordmarks example](docs/examples/assets.png)

## Usage

### 1. Deploy the API

Deploy your own instance using one of the guides:

- [Cloudflare Workers](docs/cloudflare-workers.md)
- [Docker / VPS](docs/docker.md)

To load skills from GitHub usernames, configure a server-side GitHub token once. Profile README users never need a token themselves. See [GitHub tokens](docs/github-tokens.md) for minimal token setup. Manual mode works without a token.

### 2. Try the preview

Run locally:

```bash
npm install
npm run dev
```

Open `http://localhost:3000/api/preview` in your browser.

- The preview starts with a blank skill box. Use `+` to add more and `X` to remove a row.
- Enter a GitHub username to load detected skills and proficiency levels into the boxes (requires the server token).
- Set each skill's level, and optionally enable **Icon** or **Text** to choose Devicon artwork.
- Click **Copy README snippet** when the cloud looks right.

For local testing without a GitHub token, manual mode works directly:

```bash
curl "http://localhost:3000/api?mode=manual&skills=TypeScript:10,React:9,Docker:7&scheme=dark"
```

### 3. Embed it in your profile README

Replace `https://skill-cloud.yourdomain.com` with your deployed Worker URL, custom domain, or Docker hostname, and replace `YOUR_USERNAME`:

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

You can also use manual skills directly in the URL:

```html
<img
  alt="GitHub Skill Cloud"
  src="https://skill-cloud.yourdomain.com/api?mode=manual&skills=TypeScript:10,React:9,Docker:7"
  width="100%"
/>
```

## Documentation

- **[Developer README](DEVELOPERS.md)** — API reference, technical specifications, architecture, caching, project structure, and development commands.
- [GitHub tokens](docs/github-tokens.md) — token creation and server configuration.
- [Cloudflare Workers guide](docs/cloudflare-workers.md) — local testing and deployment with Wrangler.
- [Docker guide](docs/docker.md) — Docker Compose, VPS deployment, and optional Cloudflare Tunnel.
- [Troubleshooting](docs/troubleshooting.md) — common errors and fixes.
