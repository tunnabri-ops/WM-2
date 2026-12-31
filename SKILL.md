---
name: wm-2
description: Turn web pages into clean LLM-ready Markdown. Use when an agent needs to read a public web page, list a site's URLs, crawl a small site or docs section, convert saved HTML, or chunk Markdown for RAG. Respects robots.txt; does not render JavaScript.
---

# WM-2 — web to Markdown

Run from this folder with Node.js 18+. No install, no API key.

```bash
node bin/wm2.js scrape <url> [--json] [--full] [--out file.md]
node bin/wm2.js file <page.html> [--base <url>] [--json]
node bin/wm2.js map <url>
node bin/wm2.js crawl <url> --max 10 --depth 1 --out pages/
node bin/wm2.js chunk <file.md> --max 2000 --overlap 200
```

Or start the MCP server (`node bin/wm2.js mcp`) and call `convert_html`,
`scrape_url`, `map_site`, `chunk_markdown` or `robots_check`.

Rules:
- robots.txt is respected by default; a blocked page returns
  `blockedByRobots: true` instead of content. Do not work around it.
- JavaScript-rendered pages convert only server-sent HTML; if the result
  is nearly empty, say so rather than inventing content.
- Keep crawls small (`--max` is capped at 100) and same-origin.
