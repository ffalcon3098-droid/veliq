# VELIQ Website

Static-first React, TypeScript, Vite, Tailwind CSS, React Router, Motion, and Lucide project for [veliq.online](https://veliq.online). The dock preview imports desktop components and styles from the repository root, so the build requires the desktop source alongside `website/`. Windows-specific actions are explained in the preview. The Companion preview also renders the real pairing component in preview mode, without sending a pairing request. The Agent Center panel is still illustrative.

## Local development

From this directory:

```sh
npm install
npm run dev
npm run build
npm run preview
```

The production output is `dist/`. No backend, account service, external API, or runtime font download is required by the website.

## Cloudflare Pages

Create a Cloudflare Pages project rooted at `website/`, set the build command to `npm run build`, and the output directory to `dist`. The `_redirects` file enables direct navigation to the static SPA routes. The `_headers` file sets baseline security headers and long-lived caching for fingerprinted assets.

Attach `veliq.online` as the custom domain in Cloudflare Pages and enable HTTPS there. Set `www.veliq.online` to redirect to `https://veliq.online` with a Cloudflare redirect rule (301); keep one canonical hostname. Do not change registrar DNS until the Pages project and domain are configured. No secrets or account credentials belong in this static build.

`robots.txt` and `sitemap.xml` list the public routes. Update the sitemap when routes change. Deployment and DNS changes are intentionally not performed by this project build.

The production dependency audit reports no known advisories (`npm audit --omit=dev`). The full development-tool audit currently reports a high-severity transitive Picomatch advisory in Vite's local build/dev-server tree; the static output does not include those packages. Recheck with `npm audit` before future releases and update the toolchain when a patched dependency is available.

## Release status

The download page intentionally reports that public release approval is pending. No installer URL, version, release date, size, or checksum has been configured because no approved stable release artifact is present in this repository. Add those fields only when a verified official release exists.
