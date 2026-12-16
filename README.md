# github-skill-cloud

A GitHub Action that generates proficiency-based SVG word clouds for your GitHub profile README.

## Features

- **Proficiency-based sizing**: Scale skills by level (`1–10`) defined in a simple `skills.yml`.
- **Light & Dark mode**: Automatically outputs both themes for GitHub's `<picture>` tag.
- **Zero font breakage**: Converts text to SVG `<path> ` outlines to bypass GitHub CSP font restrictions.
- **Orthogonal layouts & themes**: Supports `rectangle` and `ellipse` shapes with curated color palettes.
