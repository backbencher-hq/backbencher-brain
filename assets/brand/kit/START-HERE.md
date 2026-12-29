# Backbencher Brain · Trace

**Open [index.html](index.html) after extracting the archive.** It's an offline catalog. [Preview](preview.png) is the quick visual reference.

## One change for the Brain repository

Keep the existing Backbencher Brain heading and status badges. Replace the old 88 px image that points to the website's maskable app icon. **Only one file needs to be added**: copy [trace-badge.png](assets/brand/trace-badge.png) into `assets/brand/trace-badge.png` in the Brain repo. It is a transparent rounded tile that works on both light and dark pages.

Use this block once, between the existing heading and the status badges. The absolute URL is for a shared GitHub and npm README; it will resolve **after the image is in the public main branch** of the Brain repo.

```html
<p align="center">
  <a href="https://backbencher.cc">
    <img src="https://raw.githubusercontent.com/backbencher-hq/backbencher-brain/main/assets/brand/trace-badge.png"
         width="88" height="88" alt="Backbencher Brain" />
  </a>
</p>
```

If you prefer the full graph banner, copy [trace-graph.png](assets/brand/trace-graph.png) instead and use this image inside the same link. Do not stack both.

```html
<img src="https://raw.githubusercontent.com/backbencher-hq/backbencher-brain/main/assets/brand/trace-graph.png"
     width="720" alt="Backbencher Brain — local code intelligence for AI agents" />
```

[trace-readme.png](assets/brand/trace-readme.png) is the quieter wordmark alternative. Use width 560 and omit height. For an offline, repository-only preview, use a relative image path such as `./assets/brand/trace-badge.png`. For an immutable published image, replace `main` in the absolute URL with the commit that contains the asset.

**Release check:** verify the chosen URL returns the image without signing in. Check the README in both themes and run `npm pack --dry-run --ignore-scripts` to review the package contents. Do not put this whole kit in the npm package. The README image is separate from the npm account avatar and from the GitHub social preview. This kit does not publish or change either service.

## Message to paste into the Brain repository

> Adopt the approved Backbencher Trace identity. From the attached kit copy only assets/brand/trace-badge.png to that path in this repo. Replace the old maskable website image in the README with the 88 px linked badge from START-HERE.md. Preserve the heading, badges and technical content. Check other project-owned README and package documentation for the old single-b mark. Do not replace third-party logos, change the package name, publish a release or upload anything externally. Verify rendering and review the package file list. For GitHub's social preview use social/github-1280x640.png, separately from the README.

## Files and colors

| Use | File |
| --- | --- |
| Approved vector on dark surfaces | [marks/trace.svg](marks/trace.svg) |
| White or pale surfaces | [marks/trace-on-light.svg](marks/trace-on-light.svg) |
| Single ink | [Black](marks/trace-black.svg) · [White](marks/trace-white.svg) · [Inline currentColor](marks/trace-currentcolor.svg) |
| Header with lowercase name | [lockups/backbencher-on-dark.svg](lockups/backbencher-on-dark.svg) |
| Full product name | [Horizontal](lockups/brain-on-dark.svg) · [Stacked](lockups/stacked-on-dark.svg) |
| Profile picture | [Dark square](icons/avatar-dark.png) · [Light square](icons/avatar-light.png) — crop-safe for round avatars |
| Social cards | [GitHub](social/github-1280x640.png) · [Website](social/website-1200x630.png) |
| Browser & app icons | [Adaptive SVG](icons/favicon.svg) · [ICO](icons/favicon.ico) · [Apple](icons/apple-touch-icon.png) · [192](icons/web-app-manifest-192x192.png) · [512](icons/web-app-manifest-512x512.png) |

**On dark** means lilac #C3B4FF and mint #69E7BD on a dark background. **On light** uses violet #5B40C9 and jade #00765D. The mark and wordmark files are transparent. The wordmark lettering is outlined, so no font installation or network request is needed. The web header pairs Trace with lowercase Archivo, and the product title pairs Archivo with italic Fraunces. The graph artwork is a render of the site's recorded source map.

Keep the two nodes, edge and letter openings intact. Scale proportionally. Leave at least one stem's width around the mark. Use the icon files for tiny sizes, rather than reducing a wordmark. For inline currentColor usage put the SVG markup inside the document; an external img does not inherit surrounding CSS text color.
