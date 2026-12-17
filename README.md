# github-skill-cloud

Turn your GitHub languages and topics — or a manual list of skills — into a dynamic, proficiency-based word cloud for your GitHub profile README.

The API returns a self-contained SVG image. Add one snippet to your profile README and your skill cloud updates automatically, with light and dark themes.

![Light theme example](docs/examples/light.png)

## Overview

- **Automatic or manual skills:** use languages and repository topics from your GitHub profile, or list skills yourself with `1–10` proficiency levels.
- **README-ready:** works as a plain SVG image and switches light/dark variants with `<picture>`.
- **Visual options:** multiple themes, rectangle or ellipse layouts, three fonts, and optional [Devicon](https://devicon.dev/) icons or wordmarks.
- **No setup for profile owners:** once a skill-cloud service is hosted for you, you only add a URL to your profile README. No GitHub token is needed on your side.

## Devicon attribution

This project uses **[Devicon](https://github.com/devicons/devicon)** (`v2.18.0`, pinned) for its optional technology icons and wordmarks. Devicon is an open-source project licensed under the MIT License (Copyright © 2015 konpa). Icon and wordmark SVGs are fetched from the pinned jsDelivr CDN and embedded inline only when selected with the `icons` / `texts` parameters or in the preview. All logos and wordmarks remain trademarks of their respective owners, and their use here does not imply endorsement.

The bundled fonts (Inter, Roboto Condensed, and JetBrains Mono) are licensed under the SIL Open Font License 1.1. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the full Devicon license text, font details, and attribution notes.

## Examples

| Light                                           | Dark                                          |
| ----------------------------------------------- | --------------------------------------------- |
| ![Light theme example](docs/examples/light.png) | ![Dark theme example](docs/examples/dark.png) |

![Icons and wordmarks example](docs/examples/assets.png)

## Add it to your GitHub profile

### 1. Open your profile README

GitHub shows a special README at the top of your profile when you have a **public** repository with the **same name as your username** and a `README.md` inside it.

- If you already have that repository (for example, `octocat/octocat`) with a `README.md`, open it.
- If not, create a new public repository named exactly your GitHub username, check **Add a README file**, and create it. Then edit the `README.md`.

### 2. Paste the skill cloud snippet

Open your `README.md` for editing. Paste this where you want the cloud to appear:

<!-- prettier-ignore -->
```html
<p align="center">
  <picture>
    <source
      media="(prefers-color-scheme: dark)"
      srcset="https://github-skill-cloud.krluke.workers.dev/api?username=YOUR_USERNAME&theme=coral-navy&scheme=dark"
    />
    <source
      media="(prefers-color-scheme: light)"
      srcset="https://github-skill-cloud.krluke.workers.dev/api?username=YOUR_USERNAME&theme=coral-navy&scheme=light"
    />
    <img
      alt="GitHub Skill Cloud"
      src="https://github-skill-cloud.krluke.workers.dev/api?username=YOUR_USERNAME&theme=coral-navy&scheme=light"
      width="100%"
    />
  </picture>
</p>
```

Replace `YOUR_USERNAME` with your GitHub username. If you are using a different deployment (for example, your own custom domain), also replace `github-skill-cloud.krluke.workers.dev` with that deployment's hostname.

The `<picture>` element lets GitHub choose the dark or light version based on the visitor's theme.

### 3. Optional: use the interactive preview

If you prefer to design the cloud visually, open the hosted preview page in your browser:

**https://github-skill-cloud.krluke.workers.dev/api/preview**

In the preview you can:

- Enter your GitHub username to load detected skills and levels into the skill boxes automatically. Leave the username empty to build a manual skill list instead.
- Adjust each level, add or remove skill boxes, and optionally enable **Icon** or **Text** to choose Devicon logos or wordmarks. When Default text is used, the color swatch next to **Text** customizes its text color.
- Choose a theme, shape, font, and seed; use the **Size** slider to scale the cloud (keeping its 2:1 aspect ratio) and the **X position** / **Y position** sliders to move it within the canvas. The cloud is shown inside a GitHub profile-style **Skills** section that follows the selected light or dark scheme.
- Click **Copy README snippet** to get the exact HTML snippet to paste into your profile README.

### 4. Manual skills instead of GitHub detection

If you do not want the cloud to be generated from your GitHub repositories, you can provide a manual list directly in the URL. Each skill uses `Name:Level` where level is `1–10`:

```html
<img
  alt="GitHub Skill Cloud"
  src="https://github-skill-cloud.krluke.workers.dev/api?mode=manual&skills=TypeScript:10,React:9,Docker:7"
  width="100%"
/>
```

### 5. Commit and check your profile

Commit the `README.md` change, then open your GitHub profile page in a browser. Your profile README should render the skill cloud image; visitors on light and dark GitHub themes will see the matching variant automatically.

GitHub and CDNs may cache images for a while, so a change to your profile or URL can take a few minutes to update.

## Troubleshooting for profile owners

- **The image does not appear:** check that the service URL is working and that your profile repository is public and named exactly your username. Open the image URL directly in a browser to see the error message returned by the service.
- **The cloud is blank or shows an error about GitHub:** the hosted service may not have a GitHub token configured yet. Ask the service administrator.
- **The cloud is too crowded:** use the preview or add fewer skills, or increase the `width`/`height` query parameters in the URL.
- **Too many requests (HTTP 429):** the hosted service applies per-client rate limits to prevent abuse (120 requests per minute generally, and 30 GitHub lookups per minute for `auto`/`hybrid` modes). Wait for the `Retry-After` interval and try again. Identical image requests are cached, so normal profile views should not hit the limit.

## For developers and administrators

Run the service locally, deploy it to Cloudflare Workers or Docker, configure GitHub tokens, or read the API reference and technical details:

- **[Developer README](DEVELOPERS.md)**
- [Contributing](CONTRIBUTING.md)
- [Security policy](SECURITY.md)
- [Third-party notices](THIRD_PARTY_NOTICES.md)
- [GitHub tokens](docs/github-tokens.md)
- [Cloudflare Workers guide](docs/cloudflare-workers.md)
- [Docker guide](docs/docker.md)
- [Troubleshooting](docs/troubleshooting.md)

## License

This project is released under the [MIT License](LICENSE). Copyright © 2026 Luke Kobayashi. Third-party icons, wordmarks, and fonts are covered by their own licenses in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Disclaimer

This project is an independent open-source project and is **not affiliated with, sponsored by, or endorsed by GitHub, Inc.**, Cloudflare, Inc., or the Devicon project. "GitHub" and other product names, logos, and trademarks are the property of their respective owners.
