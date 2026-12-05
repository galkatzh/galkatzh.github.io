# galk.cc

My personal website. Plain HTML, CSS and JavaScript: no Jekyll, no build step.

## Editing

| To change…                     | edit                    |
| ------------------------------ | ----------------------- |
| name, bio, links, affiliation  | `index.html`            |
| publications                   | `papers.bib`            |
| news                           | `news.md`               |
| photo                          | `assets/img/g.jpeg`     |
| CV                             | `cv.pdf`                |
| interactive stuff              | `interactive/`, listed in `index.html` |
| colours, fonts, layout         | `assets/css/style.css`  |

Edit on GitHub (or locally) and push to `master`. The site updates about a minute later.

### Publications (`papers.bib`)

Paste BibTeX entries from arXiv, DBLP or Google Scholar. The page sorts them by year,
newest first. Optional extra fields:

```bibtex
  selected = {true},            % show under "selected" (the default view)
  hidden   = {true},            % keep in the file, don't show
  abstract = {...},             % adds an "abstract" button
  pdf      = {https://...},     % also: code, slides, poster, video, website
  venue    = {NeurIPS 2026},    % shown instead of the journal / booktitle
```

`eprint` with `archivePrefix = {arXiv}` (or `arxiv = {...}`) adds an arXiv button and `doi` adds a DOI
button. Math in `$...$` is typeset with KaTeX.

Your own name is highlighted in author lists, and co-author names can link to their pages.
Both are set in the `window.SITE` block near the top of `index.html`.

If an entry has a typo, the site skips that one entry and the deploy run in the **Actions**
tab shows a warning with its line number.

### News (`news.md`)

```markdown
## 2026-11-15
Gave a talk at [Some Workshop](https://example.com).
```

Each `##` heading holds a date (`2026-11-15`, or just `2026-11`). Under it, write anything in Markdown.
Items are sorted newest first.

### Interactive stuff (`interactive/`)

Each item is a self-contained page in its own folder, e.g. `interactive/neural-boundary/` (the Neural
Boundary Lab from whimsy, recoloured to the site palette). To list a new one on the home page, copy the
`<a class="toy">` block in `index.html`, point it at the folder and add a 16:10 screenshot to
`assets/img/interactive/`.

## Preview locally

The page loads `papers.bib` and `news.md` over HTTP, so opening `index.html` as a file won't load them.
Run a local server instead:

```sh
python3 -m http.server
# then open http://localhost:8000
```

## How it's published

`.github/workflows/deploy.yml` copies the files on `master` to the `gh-pages` branch, which GitHub
Pages serves at the custom domain in `CNAME`. It installs nothing, so there is no build to break.
