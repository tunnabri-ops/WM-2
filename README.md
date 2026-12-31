# WM-2

Turn web pages into clean, LLM-ready Markdown — scrape one page, map a
site's URLs, crawl a small site, or convert HTML you already have.
Zero dependencies, no API key, no account. `robots.txt` is respected
by default.

Inspired by [firecrawl/firecrawl](https://github.com/firecrawl/firecrawl),
the web-ingestion layer agents use to read sites as Markdown. WM-2 is an
original, local-first take on that idea: one folder, plain Node.js.

## Quick start

Requires Node.js 18 or newer. Nothing to install.

```bash
node bin/wm2.js scrape https://example.com/article
node bin/wm2.js scrape https://example.com/article --out article.md
node bin/wm2.js file saved-page.html --base https://example.com/
node bin/wm2.js map https://example.com/
node bin/wm2.js crawl https://example.com/docs --max 10 --depth 1 --out pages/
node bin/wm2.js demo
```

## What it does

- **Scrape** — fetches a page and converts the main content to Markdown:
  headings, paragraphs, links (absolutized), images, nested lists,
  tables, code blocks with language, blockquotes. Navigation, footers,
  cookie banners, scripts and forms are dropped; `--full` keeps the
  header/footer text.
- **Metadata** — title, description, author, canonical URL, language,
  Open Graph fields and publish time, plus word count, reading time
  and a rough token estimate (`--json` for everything at once).
- **Map** — lists a site's URLs from `sitemap.xml` merged with the
  homepage's links.
- **Crawl** — follows same-origin links breadth-first within page and
  depth limits, with a polite delay between requests, and can write
  one Markdown file per page.
- **Chunk** — splits Markdown into heading-aware chunks sized for RAG
  ingestion, with optional overlap.
- **robots.txt** — parsed properly (agent groups, allow/disallow,
  wildcards, longest-match wins) and checked before every scrape and
  crawl step. Blocked pages are reported, never fetched.
- **Web studio** — `node bin/wm2.js serve` opens a local page at
  `http://127.0.0.1:4172` to scrape a URL, map a site, or paste HTML.
- **MCP server** — `node bin/wm2.js mcp` exposes `convert_html`,
  `scrape_url`, `map_site`, `chunk_markdown` and `robots_check` to
  AI agents over stdio.

## Library use

```js
const { convert, scrape, crawl, mapSite, chunkMarkdown } = require('./src/core');

const { markdown, metadata, links, stats } = convert(html, 'https://example.com/');
const page = await scrape('https://example.com/article');
const chunks = chunkMarkdown(page.markdown, { maxChars: 2000, overlap: 200 });
```

## Honest limits

- **No JavaScript rendering.** WM-2 converts the HTML the server sends.
  Pages that build their content in the browser will convert thin or
  empty — there is no headless browser in a zero-dependency folder.
- **No PDF or Office parsing**, no screenshots, no structured-data
  extraction schema, and no search. It reads pages you point it at.
- **No anti-bot evasion.** It sends an honest user-agent, respects
  `robots.txt`, and stops at login walls and rate limits instead of
  working around them. You are responsible for each site's terms.
- Token counts are an estimate (characters ÷ 4), not a tokenizer.
- Crawl is capped at 100 pages per run and meant for small sites and
  documentation, not whole-web indexing.

## Tests

```bash
node --test   # 19 tests, network replaced with injected fixtures
```

## Licence

MIT — see [LICENSE](LICENSE). Changes are noted in
[CHANGELOG.md](CHANGELOG.md).
