#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const core = require('../src/core');

function usage() {
  console.log(`WM-2 — web pages to clean, LLM-ready Markdown

Usage:
  wm2 scrape <url> [--json] [--full] [--out file.md]
  wm2 file <page.html> [--base <url>] [--json] [--full]
  wm2 map <url> [--json]
  wm2 crawl <url> [--max 10] [--depth 1] [--json] [--out dir]
  wm2 chunk <file.md> [--max 2000] [--overlap 0]
  wm2 robots <robots.txt> <url>
  wm2 serve            local web studio (127.0.0.1:4172)
  wm2 mcp              MCP stdio server
  wm2 demo             convert the bundled sample page

robots.txt is respected by default. Pages that need JavaScript to render
convert only the HTML the server sends — see README limits.`);
}
function flag(args, name) { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; }
function printResult(result, json, out) {
  if (out) { fs.writeFileSync(out, result.markdown + '\n'); console.error(`wrote ${out} (${result.stats.words} words)`); return; }
  console.log(json ? JSON.stringify(result, null, 2) : result.markdown);
}
async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  const json = args.includes('--json'), full = args.includes('--full');
  if (!cmd || cmd === 'help' || cmd === '--help') return usage();
  if (cmd === 'scrape') {
    if (!args[0]) throw new Error('scrape needs a URL');
    const r = await core.scrape(args[0], { fullPage: full });
    if (r.blockedByRobots) { console.error('Blocked by robots.txt: ' + args[0]); process.exitCode = 2; return; }
    return printResult(r, json, flag(args, '--out'));
  }
  if (cmd === 'file') {
    if (!args[0]) throw new Error('file needs an HTML file');
    const r = core.convert(fs.readFileSync(args[0], 'utf8'), flag(args, '--base') || '', { fullPage: full });
    return printResult(r, json, flag(args, '--out'));
  }
  if (cmd === 'map') {
    const r = await core.mapSite(args[0]);
    return console.log(json ? JSON.stringify(r, null, 2) : r.urls.join('\n'));
  }
  if (cmd === 'crawl') {
    const r = await core.crawl(args[0], { maxPages: Number(flag(args, '--max') || 10), maxDepth: Number(flag(args, '--depth') || 1) });
    const outDir = flag(args, '--out');
    if (outDir) {
      fs.mkdirSync(outDir, { recursive: true });
      r.pages.forEach((p, i) => fs.writeFileSync(`${outDir}/${String(i + 1).padStart(3, '0')}.md`, `<!-- ${p.url} -->\n\n${p.markdown}\n`));
      console.error(`wrote ${r.pages.length} pages to ${outDir}/ (${r.errors.length} errors)`);
      return;
    }
    return console.log(json ? JSON.stringify(r, null, 2) : r.pages.map(p => `<!-- ${p.url} -->\n\n${p.markdown}`).join('\n\n---\n\n'));
  }
  if (cmd === 'chunk') {
    const md = fs.readFileSync(args[0], 'utf8');
    return console.log(JSON.stringify(core.chunkMarkdown(md, { maxChars: Number(flag(args, '--max') || 2000), overlap: Number(flag(args, '--overlap') || 0) }), null, 2));
  }
  if (cmd === 'robots') {
    const allowed = core.robotsAllows(fs.readFileSync(args[0], 'utf8'), args[1]);
    console.log(allowed ? 'allowed' : 'blocked');
    process.exitCode = allowed ? 0 : 2;
    return;
  }
  if (cmd === 'serve') { const s = require('../src/server'); const port = Number(process.env.PORT || 4172); s.listen(port, process.env.HOST || '127.0.0.1', () => console.log(`WM-2 studio at http://127.0.0.1:${port}`)); return; }
  if (cmd === 'mcp') { require('../src/mcp'); return; }
  if (cmd === 'demo') {
    const html = fs.readFileSync(require('node:path').join(__dirname, '..', 'examples', 'sample.html'), 'utf8');
    return printResult(core.convert(html, 'https://example.com/blog/post'), json);
  }
  throw new Error('unknown command: ' + cmd);
}
main().catch(e => { console.error('Error: ' + (e && e.message || e)); process.exitCode = 1; });
