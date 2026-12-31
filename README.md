# Rosa Gus / Portfólio

A Portuguese-language software engineering portfolio with an interactive project archive
and dedicated case studies. Built with Go, `templ`, TypeScript, and Vite, it runs as an
HTTP server or exports to a static site. Its visual style aspires to an “editorial
poetics of the digital archive”.

## Development

Requires Go 1.26+, Node.js 20.19+ or 22.12+ with npm, and Python 3.10+ with the dependencies in `tools/requirements.txt`.

```sh
npm install
python3 -m pip install -r tools/requirements.txt
npm run dev
```

Open `http://127.0.0.1:5173` once the server is ready. Vite updates styles and scripts,
`templ` watches templates, and changes to Go code, content, or project images restart
the Go server and refresh image dimensions.

| Command | Purpose |
| --- | --- |
| `npm run assets:dev` | Watch the production asset bundle. |
| `npm run assets:build` | Build assets and extract image dimensions. |
| `npm run card:build` | Generate the contact card PNGs and QR SVG in `web/assets/contact/`. The asset build also runs it. |
| `npm run generate` | Regenerate Go templates from `.templ` sources. |
| `npm run check` | Check TypeScript types. |
| `go test ./...` | Run Go tests. On a fresh checkout, build assets and generate templates first. |

[Pull request validation](.github/workflows/validate-pr.yml) runs the static export and
the Go, front-end, and image tooling tests. [GitHub Pages deployment](.github/workflows/deploy-pages.yml)
runs separately on pushes to `main`.

## Where to edit

Content catalogs and Markdown live in [internal/portfolio/data](internal/portfolio/data).

| File or directory | Contents |
| --- | --- |
| `profile.json` | Identity, SEO, biography, career, contact, and card copy. |
| `projects.json`, `cases/<slug>/` | Project metadata and Markdown case studies. |
| `documents.json`, `documents/` | Notes and articles. |
| `archive.json`, `apps.json` | Archive layout, collections, links, and app metadata. |
| `cmd/portfolio`, `cmd/export`, `internal/sitepath` | Server, static export, and URL handling. |
| `web/views`, `web/scripts`, `web/styles`, `web/assets` | Templates, interactions, styles, and source assets. |

### Projects and career

- Give each project a unique `slug` and a `#RRGGBB` tone. Reference media in
  `web/assets/projects/` and set `media.cover` when media is available. The asset
  build derives `width` and `height`. Rebuild assets after replacing images.
- In the optional `caseStudy.sections` array, list sections in reading order.
  Each needs a unique lowercase English kebab-case `id`, a display `title`, and
  a `content` path such as `cases/fuste-confere/how-it-works.md`. Match the filename
  to the ID. The IDs `gallery` and `practice` and the suffix `-heading` are reserved.
  The case page adds a gallery when media is available and ends with technical details.
- To link a related project, add a `relations` entry such as
  `{"ref":"abrigo-do-wlad","label":"Design system for"}`. The first relation appears
  on the featured card. The target can be consulted without its own grid entry.
  Relations are directional and reject missing targets, empty labels, self-links,
  and duplicates.
- Add milestones to `career.entries` in start-date order, earliest first.
  Use `evidenceSlugs` to link case studies or `detail` to add a short note.

### Notes and articles

In `documents.json`, give each document a unique `slug`, a `kind` of `note` or
`article`, and a `content` path such as `documents/boas-vindas.md`.
Add a `document` item in `archive.json` to show it in the Acervo.

- Notes open in a window. Set `title` and optional `summary`, `date`, and
  `updatedAt` in the catalog. Use `YYYY-MM-DD` dates. The window shows
  `updatedAt` as **Última edição**.
- Articles open at `/article/<slug>` and are included in the static export.
  Use YAML front matter. Only `title` is required. The author's name defaults
  to the profile display name, and reading time is calculated from the body.
  Older articles without front matter can use their catalog metadata.

```markdown
---
title: "How Alice and Bob review code"
author: "Alice"
date: 2026-11-18
summary: "A short walkthrough of a code review."
---

Alice asks Bob to review a change before merging it.
```

### Inline definitions

In an article or case section, use a footnote ID starting with `tip-` for a
brief definition. Write the definition in the same Markdown file as its reference.

```markdown
Alice sends Bob a patch[^tip-patch].

[^tip-patch]: A file that describes changes to source code.
```

A single paragraph of plain text up to 160 characters gets a superscript `?`.
Hover, focus, click, or tap to read the definition in the tooltip, even with
JavaScript disabled. Longer or formatted definitions use a numbered footnote,
as do regular footnotes such as `[^source]`.

### Archive grid

Edit `archive.json`. The `items` order defines the initial grid and the order
restored by **Reorganizar**. Keep each `id` unique and stable. Dragged positions
are saved by ID, and session storage preserves grid and reading context when
opening an article.

| Task | Configuration |
| --- | --- |
| Add a project, document, collection, or app | Set `type` to `project`, `document`, `collection`, or `app` and use the catalog key in `ref`. The built-in apps are `snake` and `ski`. |
| Add a link | Use `type: "link"` with a `label` and a short `icon`. Set an absolute HTTP(S) `url` or a `source` of `contact.githubURL`, `contact.linkedInURL`, or `contact.sourceURL`. An empty profile URL hides the link. |
| Hide or remove an item | Set `"visible": false` to hide it temporarily, or remove its entry from `items`. Published case and article URLs remain available. |
| Configure a collection | Set `id`, `label`, `symbol`, and `capabilities` in `collections`, then reference it from `items`. Projects can match multiple collections. One collection can use `"fallback": true` instead of capabilities. Set `"hideWhenEmpty": true` to omit an empty folder. |

A project can remain visible through a collection when its standalone icon is
hidden. Adjust collection rules or project capabilities to remove it from the
archive entirely. Startup and export validate catalog entries, including hidden
ones. Remove references when deleting source content.

On the home URL, `?open=<id>` opens a window over the current panel. For example,
`/portfolio/?open=contact-card` opens the contact card over Home. A fragment such
as `#contact` selects a panel independently. The parameter can also select a
collection or project in the archive. On case and article pages, use an enabled
app's slug, as in `[Play Ski](?open=ski)`.

On wide screens, the underlined title in a note or app opens its metadata.
An app's `slug` in `apps.json` matches the archive item's `ref`. Optional app
fields include `publishedAt` (`YYYY-MM-DD`), `version`, repository-relative
`sourcePath`, and `license`. Apps and notes accept ordered `metadata` rows
with `label` and `value`. Apps also accept `credits` in that format.

### Project covers and previews

Create a 1200×800 duotone WebP cover from an untreated image. The tool refuses
to overwrite an existing file. Use `npm run images:covers -- --help` for options.

```sh
npm run images:covers -- \
  path/to/original.jpg web/assets/projects/covers/project-slug.webp \
  --cover --shadow '#000000' --highlight '#577142'
python3 tools/preview_covers.py
```

The preview tool uses mapped originals in `web/assets/untreated` to create
lossless WebPs at 86×58, 172×116, and 258×174 in
`web/assets/projects/covers/previews`. Set `media.preview` to use one in the
grid independently of the main cover.

### Regenerate the 404 videos

With FFmpeg (including `libvpx-vp9`), ffprobe, and the Python dependencies
installed, run this from the repository root using the untreated clip.

```sh
python3 tools/rosa_reticula_404.py path/to/404.mp4 web/assets/not-found
```

The script uses the Rosa-retícula `black` profile with 2×2 reticle blocks. It
replaces `reticula.webm`, `reticula-poster.webp` (the first frame), `reticula.json`,
and `lanterna.webm`, which packs the reticle on the left and the clean image on
the right.

## Build and deployment

For the HTTP server, run `npm run build` and then `./bin/portfolio`.
Set `SITE_ORIGIN` to the public origin for canonical and social metadata.
Rebuild the server or static site to publish content changes.

For GitHub Pages:

```sh
SITE_ORIGIN=https://rosa-gus.github.io \
SITE_BASE_PATH= \
npm run site:build
```

| Variable | Export CLI flag | Default |
| --- | --- | --- |
| `SITE_ORIGIN` | `--origin` | `http://localhost:8080` |
| `SITE_BASE_PATH` | `--base-path` | Empty |
| `SITE_OUTPUT` | `--output` | `public` |

Pass flags with `npm run site:build -- --origin https://example.com`. The output
directory must be repository-relative, dedicated to exports, and neither the
repository root nor a symlink. A successful export replaces its contents.

The export includes pages, assets, `.nojekyll`, `sitemap.xml`, and `robots.txt`.
Publish from the `rosa-gus.github.io` repository with GitHub Actions selected
as the Pages source. Submit `https://rosa-gus.github.io/sitemap.xml` in Search
Console. Root exports also include redirect pages under `/portfolio/` for Home,
case studies, and articles, preserving query parameters and fragments through
JavaScript. Without JavaScript, each redirect provides a link to its new URL.

## Credits

- About video by [brixiv / Pexels](https://www.pexels.com/@brixiv/).
- Original 404 video by [Sam Jae / Pexels](https://www.pexels.com/@sam-jae-5539525/).
- Favicon photograph by [Diane Helentjaris / Unsplash](https://unsplash.com/@dhelentjaris).
- Project photographs are credited in `media.coverCredit` in [projects.json](internal/portfolio/data/projects.json).
- [Ski audio credits](web/scripts/games/ski/audio/README.md).

## License

Copyright © 2026 Luis Gustavo R.C.

- Source code under [GNU AGPL v3](LICENSE.txt).
- Ski TypeScript under [GNU GPL v3](web/scripts/games/ski/LICENSE.md).
- Ski sprites under [CC0 1.0](web/assets/ski/LICENSE.md).
- Portfolio copy, case studies, media, and identities under separate terms in [CONTENT_NOTICE.md](CONTENT_NOTICE.md).
