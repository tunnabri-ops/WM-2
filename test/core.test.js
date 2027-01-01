'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const core = require('../src/core');

const sample = fs.readFileSync(path.join(__dirname, '..', 'examples', 'sample.html'), 'utf8');
const BASE = 'https://example.com/blog/post';

test('converts the sample page to clean markdown', () => {
  const r = core.convert(sample, BASE);
  assert.match(r.markdown, /^# Shipping Clean Data to Agents/m);
  assert.match(r.markdown, /\*\*menus\*\*/);
  assert.match(r.markdown, /\[the docs\]\(https:\/\/example\.com\/docs\)/);
  assert.doesNotMatch(r.markdown, /Pricing|Copyright nobody|console\.log/);
});
test('metadata: title, description, canonical, language', () => {
  const m = core.extractMetadata(sample, BASE);
  assert.equal(m.title, 'Shipping Clean Data to Agents');
  assert.match(m.description, /clean Markdown/);
  assert.equal(m.canonical, 'https://example.com/blog/post');
  assert.equal(m.language, 'en');
});
test('tables become markdown tables', () => {
  const r = core.convert(sample, BASE);
  assert.match(r.markdown, /\| Format \| Tokens \|/);
  assert.match(r.markdown, /\| Markdown \| 2,100 \|/);
});
test('code blocks keep language, blockquotes and images survive', () => {
  const r = core.convert(sample, BASE);
  assert.match(r.markdown, /```js\nconst md = convert\(html\);\n```/);
  assert.match(r.markdown, /> Context is a budget/);
  assert.match(r.markdown, /!\[Token chart\]\(https:\/\/example\.com\/img\/chart\.png\)/);
});
test('lists: unordered, ordered and nested', () => {
  const md = core.htmlToMarkdown('<main><ol><li>One</li><li>Two<ul><li>Nested</li></ul></li></ol></main>', BASE);
  assert.match(md, /1\. One/);
  assert.match(md, /2\. Two/);
  assert.match(md, / {2}- Nested/);
});
test('entities decode, including numeric', () => {
  assert.equal(core.decodeEntities('Fish &amp; Chips &#8212; &#x2014; &copy;'), 'Fish & Chips — — ©');
});
test('dangerous link schemes are dropped', () => {
  const md = core.htmlToMarkdown('<main><p><a href="javascript:alert(1)">click</a> and <a href="/ok">ok</a></p></main>', BASE);
  assert.doesNotMatch(md, /javascript:/);
  assert.match(md, /\[ok\]\(https:\/\/example\.com\/ok\)/);
});
test('extractLinks dedupes and absolutizes, skips mailto/anchors', () => {
  const links = core.extractLinks('<a href="/a">A</a><a href="/a">A2</a><a href="#x">x</a><a href="mailto:a@b.c">m</a>', BASE);
  assert.deepEqual(links.map(l => l.url), ['https://example.com/a']);
});
test('normalizeUrl strips tracking params and hash', () => {
  assert.equal(core.normalizeUrl('https://example.com/p/?utm_source=x&id=3#top'), 'https://example.com/p?id=3');
});
test('stats counts words and estimates tokens', () => {
  const s = core.stats('one two three four');
  assert.equal(s.words, 4);
  assert.ok(s.estimatedTokens >= 4);
});
test('robots: disallow, allow override, agent groups, wildcard', () => {
  const robots = 'User-agent: *\nDisallow: /private/\nAllow: /private/public.html\n\nUser-agent: wm-2\nDisallow: /no-bots/\n';
  assert.equal(core.robotsAllows(robots, 'https://example.com/private/x', 'other'), false);
  assert.equal(core.robotsAllows(robots, 'https://example.com/private/public.html', 'other'), true);
  assert.equal(core.robotsAllows(robots, 'https://example.com/no-bots/x'), false);
  assert.equal(core.robotsAllows(robots, 'https://example.com/blog'), true);
  assert.equal(core.robotsAllows('User-agent: *\nDisallow: /*.pdf$', 'https://example.com/a.pdf', 'x'), false);
});
test('parseSitemap reads loc entries and detects index', () => {
  const s = core.parseSitemap('<urlset><url><loc>https://example.com/a</loc></url><url><loc>https://example.com/b</loc></url></urlset>');
  assert.equal(s.isIndex, false);
  assert.deepEqual(s.urls, ['https://example.com/a', 'https://example.com/b']);
  assert.equal(core.parseSitemap('<sitemapindex><sitemap><loc>https://example.com/s1.xml</loc></sitemap></sitemapindex>').isIndex, true);
});
test('planCrawl filters origin, assets, depth and limit', () => {
  const plan = core.planCrawl('https://example.com/', [
    { url: 'https://example.com/a', depth: 1 },
    { url: 'https://other.com/a', depth: 1 },
    { url: 'https://example.com/logo.png', depth: 1 },
    { url: 'https://example.com/deep', depth: 5 },
    { url: 'https://example.com/b', depth: 1 },
  ], { maxPages: 2, maxDepth: 2 });
  assert.deepEqual(plan.queue.map(q => q.url), ['https://example.com/', 'https://example.com/a']);
  assert.equal(plan.skipped.length, 4);
});
test('chunkMarkdown is heading-aware and respects maxChars', () => {
  const md = '# Title\n\n' + 'word '.repeat(200) + '\n\n## Next\n\nshort section';
  const chunks = core.chunkMarkdown(md, { maxChars: 400 });
  assert.ok(chunks.length > 2);
  assert.ok(chunks.every(c => c.characters <= 400));
  assert.equal(chunks[chunks.length - 1].heading, 'Next');
});
test('scrape uses injected fetch and respects robots', async () => {
  const pages = {
    'https://example.com/robots.txt': 'User-agent: *\nDisallow: /blocked\n',
    'https://example.com/page': sample,
  };
  const fakeFetch = async url => ({ ok: true, status: 200, url, headers: { get: () => 'text/html' }, text: async () => pages[url] || '' });
  const ok = await core.scrape('https://example.com/page', { fetch: fakeFetch });
  assert.match(ok.markdown, /Shipping Clean Data/);
  const blocked = await core.scrape('https://example.com/blocked', { fetch: fakeFetch });
  assert.equal(blocked.blockedByRobots, true);
});
test('crawl follows same-origin links within limits (injected fetch)', async () => {
  const site = {
    'https://example.com/robots.txt': 'User-agent: *\nAllow: /\n',
    'https://example.com/': '<main><h1>Home</h1><p>hello world this is the home page with enough text</p><a href="/two">two</a> <a href="https://other.com/x">ext</a></main>',
    'https://example.com/two': '<main><h1>Two</h1><p>second page content here for the crawl test</p></main>',
  };
  const fakeFetch = async url => ({ ok: url in site, status: url in site ? 200 : 404, url, headers: { get: () => 'text/html' }, text: async () => site[url] || '' });
  const r = await core.crawl('https://example.com/', { fetch: fakeFetch, maxPages: 5, maxDepth: 1, delayMs: 0 });
  assert.equal(r.pages.length, 2);
  assert.deepEqual(r.pages.map(p => p.title), ['', '']);
  assert.ok(r.totalWords > 10);
});
test('mapSite merges sitemap and homepage links (injected fetch)', async () => {
  const site = {
    'https://example.com/sitemap.xml': '<urlset><url><loc>https://example.com/a</loc></url></urlset>',
    'https://example.com/robots.txt': 'User-agent: *\nAllow: /\n',
    'https://example.com/': '<main><h1>Home</h1><p>home page text for mapping test purposes</p><a href="/b">b</a></main>',
  };
  const fakeFetch = async url => ({ ok: url in site, status: url in site ? 200 : 404, url, headers: { get: () => 'text/html' }, text: async () => site[url] || '' });
  const r = await core.mapSite('https://example.com/', { fetch: fakeFetch });
  assert.ok(r.urls.includes('https://example.com/a'));
  assert.ok(r.urls.includes('https://example.com/b'));
});
test('fullPage keeps header/footer text, default drops it', () => {
  assert.doesNotMatch(core.convert(sample, BASE).markdown, /Privacy/);
  assert.match(core.convert(sample, BASE, { fullPage: true }).markdown, /Privacy/);
});
test('empty and junk input do not crash', () => {
  assert.equal(core.convert('', '').markdown, '');
  assert.equal(typeof core.convert('<<<not html>>>', '').markdown, 'string');
});

test('stats reports zero reading time for empty markdown', () => {
  assert.deepEqual(core.stats(''), { characters: 0, words: 0, readingMinutes: 0, estimatedTokens: 0 });
  assert.equal(core.stats('one two three').readingMinutes, 1);
});

test('srcset-only images are converted and listed once', () => {
  const html = '<main><p>' + 'word '.repeat(30) + '</p>' +
    '<img srcset="/a-400.jpg 400w, /a-800.jpg 800w" alt="A">' +
    '<img src="/a-400.jpg" alt="A again"></main>';
  const r = core.convert(html, 'https://example.com/post');
  assert.match(r.markdown, /!\[A\]\(https:\/\/example\.com\/a-400\.jpg\)/);
  assert.deepEqual(r.images, [{ src: 'https://example.com/a-400.jpg', alt: 'A' }]);
});

test('link text brackets and URL parentheses stay valid markdown', () => {
  const html = '<main><p><a href="https://example.com/a_(b)">see [docs]</a> ' +
    'word '.repeat(30) + '</p></main>';
  const md = core.htmlToMarkdown(html, 'https://example.com/');
  assert.match(md, /\[see \\\[docs\\\]\]\(https:\/\/example\.com\/a_%28b%29\)/);
});
