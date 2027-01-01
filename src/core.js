'use strict';
/* WM-2 core: turn web pages into clean, LLM-ready Markdown. Zero dependencies.
   No browser rendering: pages that need JavaScript to show content will
   convert only the HTML the server actually sends. That limit is stated
   plainly in the README rather than hidden. */

const ENTITIES = { amp:'&', lt:'<', gt:'>', quot:'"', apos:"'", nbsp:' ', copy:'©', reg:'®', trade:'™', hellip:'…', mdash:'—', ndash:'–', lsquo:'‘', rsquo:'’', ldquo:'“', rdquo:'”', laquo:'«', raquo:'»', deg:'°', middot:'·', bull:'•', eacute:'é', agrave:'à', ccedil:'ç', ouml:'ö', uuml:'ü', auml:'ä', szlig:'ß', ntilde:'ñ' };

function decodeEntities(s) {
  return String(s == null ? '' : s)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => safeCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => safeCode(parseInt(d, 10)))
    .replace(/&([a-zA-Z][a-zA-Z0-9]+);/g, (m, name) => (name in ENTITIES ? ENTITIES[name] : m));
}
function safeCode(n) { try { return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; } catch { return ''; } }

function attr(tag, name) {
  const m = new RegExp('\\b' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s>]+))', 'i').exec(tag);
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '') : '';
}
function stripTags(html) {
  return decodeEntities(String(html).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' '))
    .replace(/[ \t\r\f\v]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
function absolutize(href, base) {
  href = String(href || '').trim();
  if (!href || /^(javascript:|data:|vbscript:)/i.test(href)) return '';
  if (/^(mailto:|tel:)/i.test(href)) return href;
  try { return base ? new URL(href, base).href : new URL(href).href; } catch { return href; }
}
function imageSrc(tag, base) {
  const direct = attr(tag, 'src') || attr(tag, 'data-src');
  if (direct) return absolutize(direct, base);
  // Responsive images often carry only srcset; take the first candidate.
  const srcset = attr(tag, 'srcset') || attr(tag, 'data-srcset');
  const first = srcset.split(',')[0].trim().split(/\s+/)[0];
  return first ? absolutize(first, base) : '';
}
function normalizeUrl(u) {
  try {
    const url = new URL(u);
    url.hash = '';
    for (const k of [...url.searchParams.keys()]) if (/^(utm_|fbclid|gclid|mc_)/i.test(k)) url.searchParams.delete(k);
    if (url.pathname.length > 1 && url.pathname.endsWith('/')) url.pathname = url.pathname.slice(0, -1);
    return url.href;
  } catch { return String(u || '').trim(); }
}

function extractMetadata(html, baseUrl) {
  const h = String(html || '');
  const meta = {};
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(h);
  meta.title = title ? stripTags(title[1]) : '';
  const lang = /<html[^>]*\blang\s*=\s*["']([^"']+)["']/i.exec(h);
  meta.language = lang ? lang[1] : '';
  for (const tag of h.match(/<meta\b[^>]*>/gi) || []) {
    const key = (attr(tag, 'name') || attr(tag, 'property')).toLowerCase();
    const val = attr(tag, 'content');
    if (!val) continue;
    if (key === 'description') meta.description = val;
    else if (key === 'author') meta.author = val;
    else if (key === 'og:title') meta.ogTitle = val;
    else if (key === 'og:description') meta.ogDescription = val;
    else if (key === 'og:image') meta.ogImage = absolutize(val, baseUrl);
    else if (key === 'article:published_time') meta.publishedAt = val;
  }
  const canon = (h.match(/<link\b[^>]*>/gi) || []).find(t => /rel\s*=\s*["']?canonical/i.test(t));
  meta.canonical = canon ? absolutize(attr(canon, 'href'), baseUrl) : (baseUrl || '');
  if (!meta.title && meta.ogTitle) meta.title = meta.ogTitle;
  if (!meta.description && meta.ogDescription) meta.description = meta.ogDescription;
  return meta;
}

const DROP = ['script','style','noscript','iframe','svg','form','button','input','select','textarea','nav','footer','header','aside','dialog','template','object','embed','canvas','video','audio','map'];
function cleanHtml(html, keepChrome) {
  let h = String(html || '').replace(/<!--[\s\S]*?-->/g, '').replace(/<head\b[\s\S]*?<\/head\s*>/gi, '');
  const drop = keepChrome ? DROP.filter(t => !['nav','footer','header','aside'].includes(t)) : DROP;
  for (const t of drop) h = h.replace(new RegExp('<' + t + '\\b[\\s\\S]*?<\\/' + t + '\\s*>', 'gi'), '');
  h = h.replace(/<(input|link|meta|source|track|wbr|col)\b[^>]*\/?>/gi, '');
  // Drop obvious chrome by class/id hints, only for block containers.
  h = h.replace(/<(div|section|span)\b[^>]*(?:class|id)\s*=\s*["'][^"']*(cookie|popup|modal|banner-ad|advert|newsletter|subscribe-box|social-share|share-buttons|sidebar|breadcrumb|pagination|related-posts)[^"']*["'][^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  return h;
}
function mainContent(html) {
  const h = cleanHtml(html);
  for (const t of ['main', 'article']) {
    const blocks = [...h.matchAll(new RegExp('<' + t + '\\b[^>]*>([\\s\\S]*?)<\\/' + t + '\\s*>', 'gi'))].map(m => m[1]);
    if (blocks.length) {
      const best = blocks.sort((a, b) => stripTags(b).length - stripTags(a).length)[0];
      if (stripTags(best).length >= 80) return best;
    }
  }
  const body = /<body\b[^>]*>([\s\S]*?)<\/body\s*>/i.exec(h);
  return body ? body[1] : h;
}

// Parentheses or spaces in a URL would end the Markdown link early.
const mdUrl = u => u.replace(/ /g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29');
const mdText = t => t.replace(/([\[\]])/g, '\\$1');
function inline(html, base) {
  let s = String(html || '');
  s = s.replace(/<img\b[^>]*>/gi, tag => {
    const src = imageSrc(tag, base);
    const alt = attr(tag, 'alt');
    return src ? `![${mdText(alt)}](${mdUrl(src)})` : '';
  });
  s = s.replace(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi, (_, attrs, inner) => {
    const href = absolutize(attr('<a' + attrs + '>', 'href'), base);
    const text = inline(inner, base).trim() || href;
    return href && !href.startsWith('#') ? `[${mdText(text)}](${mdUrl(href)})` : text;
  });
  s = s.replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi, (_, _t, i) => { const t = inline(i, base).trim(); return t ? `**${t}**` : ''; });
  s = s.replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi, (_, _t, i) => { const t = inline(i, base).trim(); return t ? `*${t}*` : ''; });
  s = s.replace(/<code\b[^>]*>([\s\S]*?)<\/code\s*>/gi, (_, i) => '`' + stripTags(i).replace(/`/g, '') + '`');
  s = s.replace(/<(del|s|strike)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi, (_, _t, i) => `~~${inline(i, base).trim()}~~`);
  s = s.replace(/<br\s*\/?>/gi, '\n');
  return decodeEntities(s.replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ');
}
function cleanInline(s) { return s.replace(/ ?\n ?/g, '\n').replace(/[ \t]{2,}/g, ' ').trim(); }

function tableToMarkdown(tableHtml, base) {
  const rows = [...tableHtml.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/gi)].map(r =>
    [...r[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]\s*>/gi)].map(c => cleanInline(inline(c[1], base)).replace(/\|/g, '\\|').replace(/\n/g, ' ')));
  const usable = rows.filter(r => r.length);
  if (!usable.length) return '';
  const width = Math.max(...usable.map(r => r.length));
  const pad = r => Array.from({ length: width }, (_, i) => r[i] || '');
  const lines = ['| ' + pad(usable[0]).join(' | ') + ' |', '| ' + Array(width).fill('---').join(' | ') + ' |'];
  for (const r of usable.slice(1)) lines.push('| ' + pad(r).join(' | ') + ' |');
  return lines.join('\n');
}
function listToMarkdown(listHtml, base, ordered, depth) {
  // Pull nested lists out first (scanner honours nesting), leave placeholders.
  let html = String(listHtml);
  const nestedBlocks = [];
  for (let guard = 0; guard < 50; guard++) {
    const open = /<([uo])l\b[^>]*>/i.exec(html);
    if (!open) break;
    const tagRe = /<\/?[uo]l\b[^>]*>/gi;
    tagRe.lastIndex = open.index;
    let d = 0, end = -1, m;
    while ((m = tagRe.exec(html))) {
      if (m[0].startsWith('</')) { d--; if (d === 0) { end = tagRe.lastIndex; break; } }
      else d++;
    }
    if (end < 0) break;
    const whole = html.slice(open.index, end);
    const body = whole.slice(open[0].length, whole.lastIndexOf('</'));
    nestedBlocks.push(listToMarkdown(body, base, open[1] === 'o', depth + 1));
    html = html.slice(0, open.index) + `\u0003${nestedBlocks.length - 1}\u0004` + html.slice(end);
  }
  const items = [];
  const re = /<li\b[^>]*>([\s\S]*?)(?=<li\b|$)/gi;
  let m, i = 1;
  while ((m = re.exec(html))) {
    const inner = m[1].replace(/<\/[uo]l\s*>/gi, '');
    const refs = [...inner.matchAll(/\u0003(\d+)\u0004/g)].map(x => Number(x[1]));
    const text = cleanInline(inline(inner.replace(/\u0003\d+\u0004/g, ''), base));
    if (text) items.push('  '.repeat(depth) + (ordered ? `${i++}. ` : '- ') + text);
    for (const r of refs) if (nestedBlocks[r]) items.push(nestedBlocks[r]);
  }
  return items.join('\n');
}

function htmlToMarkdown(html, baseUrl, options) {
  const opts = options || {};
  const content = opts.fullPage ? cleanHtml(html, true) : mainContent(html);
  let h = content;
  const blocks = [];
  const token = i => `\u0001${i}\u0002`;
  const stash = md => { blocks.push(md); return `\n\n${token(blocks.length - 1)}\n\n`; };
  h = h.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre\s*>/gi, (_, inner) => {
    const code = decodeEntities(inner.replace(/<[^>]+>/g, '')).replace(/\n+$/, '');
    const langM = /class\s*=\s*["'][^"']*language-([a-z0-9+-]+)/i.exec(_);
    return stash('```' + (langM ? langM[1] : '') + '\n' + code + '\n```');
  });
  h = h.replace(/<table\b[^>]*>([\s\S]*?)<\/table\s*>/gi, (_, inner) => stash(tableToMarkdown(inner, baseUrl)));
  h = h.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote\s*>/gi, (_, inner) =>
    stash(cleanInline(inline(inner.replace(/<\/p\s*>/gi, '\n\n'), baseUrl)).split('\n').map(l => '> ' + l).join('\n')));
  // Lists: scan for the outermost list, honouring nesting depth.
  for (let guard = 0; guard < 50; guard++) {
    const open = /<([uo])l\b[^>]*>/i.exec(h);
    if (!open) break;
    const tagRe = /<\/?[uo]l\b[^>]*>/gi;
    tagRe.lastIndex = open.index;
    let depth = 0, end = -1, m;
    while ((m = tagRe.exec(h))) {
      if (m[0].startsWith('</')) { depth--; if (depth === 0) { end = tagRe.lastIndex; break; } }
      else depth++;
    }
    if (end < 0) break;
    const whole = h.slice(open.index, end);
    const body = whole.slice(open[0].length, whole.lastIndexOf('</'));
    h = h.slice(0, open.index) + stash(listToMarkdown(body, baseUrl, open[1] === 'o', 0)) + h.slice(end);
  }
  h = h.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi, (_, lvl, inner) => {
    const text = cleanInline(inline(inner, baseUrl));
    return text ? stash('#'.repeat(Number(lvl)) + ' ' + text) : '';
  });
  h = h.replace(/<hr\b[^>]*\/?>/gi, () => stash('---'));
  h = h.replace(/<(p|div|section|article|figure|figcaption|dt|dd|summary|details)\b[^>]*>/gi, '\n\n').replace(/<\/(p|div|section|article|figure|figcaption|dt|dd|summary|details)\s*>/gi, '\n\n');
  let md = cleanInline(inline(h, baseUrl));
  for (let i = 0; i < 5 && /\u0001\d+\u0002/.test(md); i++) md = md.replace(/\u0001(\d+)\u0002/g, (_, n) => blocks[Number(n)] || '');
  md = md.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return md;
}

function extractLinks(html, baseUrl) {
  const seen = new Map();
  for (const m of String(html || '').matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)) {
    const raw = attr('<a' + m[1] + '>', 'href');
    if (!raw || raw.startsWith('#')) continue;
    const href = absolutize(raw, baseUrl);
    if (!href || /^(mailto:|tel:)/i.test(href)) continue;
    const key = normalizeUrl(href);
    if (!seen.has(key)) seen.set(key, { url: href, text: stripTags(m[2]).slice(0, 200) });
  }
  return [...seen.values()];
}
function extractImages(html, baseUrl) {
  const out = [];
  const seen = new Set();
  for (const tag of String(html || '').match(/<img\b[^>]*>/gi) || []) {
    const src = imageSrc(tag, baseUrl);
    if (src && !seen.has(src)) { seen.add(src); out.push({ src, alt: attr(tag, 'alt') }); }
  }
  return out;
}
function stats(markdown) {
  const text = String(markdown || '');
  const words = (text.match(/\S+/g) || []).length;
  return { characters: text.length, words, readingMinutes: words ? Math.max(1, Math.round(words / 200)) : 0, estimatedTokens: Math.ceil(text.length / 4) };
}
function convert(html, baseUrl, options) {
  const metadata = extractMetadata(html, baseUrl);
  const markdown = htmlToMarkdown(html, baseUrl, options);
  return { metadata, markdown, links: extractLinks(html, baseUrl), images: extractImages(html, baseUrl), stats: stats(markdown) };
}

/* robots.txt */
function parseRobots(text) {
  const groups = [];
  let current = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const i = line.indexOf(':');
    if (i < 0) continue;
    const key = line.slice(0, i).trim().toLowerCase(), value = line.slice(i + 1).trim();
    if (key === 'user-agent') {
      if (!current || current.rules.length) { current = { agents: [], rules: [], crawlDelay: null }; groups.push(current); }
      current.agents.push(value.toLowerCase());
    } else if (current && (key === 'allow' || key === 'disallow')) current.rules.push({ allow: key === 'allow', path: value });
    else if (current && key === 'crawl-delay') current.crawlDelay = Number(value) || null;
    else if (key === 'sitemap') (groups.sitemaps ||= []).push(value);
  }
  groups.sitemaps = groups.sitemaps || [];
  return groups;
}
function robotsAllows(robotsText, url, agent) {
  let path;
  try { const u = new URL(url); path = u.pathname + u.search; } catch { return true; }
  const groups = typeof robotsText === 'string' ? parseRobots(robotsText) : robotsText;
  const name = String(agent || 'wm-2').toLowerCase();
  const group = groups.find(g => g.agents.includes(name)) || groups.find(g => g.agents.includes('*'));
  if (!group) return true;
  let best = null;
  for (const rule of group.rules) {
    if (!rule.path) continue;
    const pattern = rule.path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$');
    if (new RegExp('^' + pattern).test(path) && (!best || rule.path.length >= best.path.length)) best = rule;
  }
  return best ? best.allow : true;
}
function parseSitemap(xml) {
  const urls = [...String(xml || '').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map(m => decodeEntities(m[1]));
  const isIndex = /<sitemapindex/i.test(String(xml || ''));
  return { isIndex, urls: [...new Set(urls)] };
}

/* Crawl planning (pure, testable) */
function planCrawl(startUrl, discovered, options) {
  const opts = options || {};
  const maxPages = Math.min(Math.max(opts.maxPages || 20, 1), 500);
  const maxDepth = opts.maxDepth == null ? 2 : opts.maxDepth;
  const sameOrigin = opts.sameOrigin !== false;
  const exclude = (opts.exclude || []).map(p => p instanceof RegExp ? p : new RegExp(p, 'i'));
  let origin = '';
  try { origin = new URL(startUrl).origin; } catch { return { queue: [], skipped: [{ url: startUrl, reason: 'invalid start URL' }] }; }
  const seen = new Set([normalizeUrl(startUrl)]);
  const queue = [{ url: normalizeUrl(startUrl), depth: 0 }];
  const skipped = [];
  const items = (discovered || []).map(d => typeof d === 'string' ? { url: d, depth: 1 } : d);
  for (const item of items) {
    const url = normalizeUrl(item.url || '');
    const depth = item.depth == null ? 1 : item.depth;
    if (!url || seen.has(url)) continue;
    let reason = '';
    try {
      const u = new URL(url);
      if (!/^https?:$/.test(u.protocol)) reason = 'not http(s)';
      else if (sameOrigin && u.origin !== origin) reason = 'different origin';
      else if (depth > maxDepth) reason = 'beyond max depth';
      else if (/\.(png|jpe?g|gif|svg|webp|ico|css|js|zip|gz|mp4|mp3|woff2?|ttf)(\?|$)/i.test(u.pathname)) reason = 'asset file';
      else if (exclude.some(r => r.test(url))) reason = 'excluded pattern';
    } catch { reason = 'invalid URL'; }
    seen.add(url);
    if (reason) { skipped.push({ url, reason }); continue; }
    if (queue.length >= maxPages) { skipped.push({ url, reason: 'page limit reached' }); continue; }
    queue.push({ url, depth });
  }
  return { queue, skipped };
}

/* Heading-aware chunking for RAG */
function chunkMarkdown(markdown, options) {
  const opts = options || {};
  const maxChars = Math.max(opts.maxChars || 2000, 200);
  const overlap = Math.min(Math.max(opts.overlap || 0, 0), Math.floor(maxChars / 2));
  const sections = [];
  let heading = '', buf = [];
  const flush = () => { const text = buf.join('\n').trim(); if (text) sections.push({ heading, text }); buf = []; };
  for (const line of String(markdown || '').split('\n')) {
    if (/^#{1,6}\s/.test(line)) { flush(); heading = line.replace(/^#+\s*/, '').trim(); buf.push(line); }
    else buf.push(line);
  }
  flush();
  const chunks = [];
  for (const sec of sections) {
    if (sec.text.length <= maxChars) { chunks.push({ heading: sec.heading, text: sec.text }); continue; }
    const paras = sec.text.split(/\n{2,}/);
    let cur = '';
    for (const p of paras) {
      if (p.length > maxChars) {
        if (cur) { chunks.push({ heading: sec.heading, text: cur }); cur = ''; }
        for (let i = 0; i < p.length; i += maxChars - overlap) chunks.push({ heading: sec.heading, text: p.slice(i, i + maxChars) });
        continue;
      }
      if ((cur + '\n\n' + p).length > maxChars && cur) { chunks.push({ heading: sec.heading, text: cur }); cur = overlap && cur.length > overlap ? cur.slice(-overlap) + '\n\n' + p : p; }
      else cur = cur ? cur + '\n\n' + p : p;
    }
    if (cur) chunks.push({ heading: sec.heading, text: cur });
  }
  return chunks.map((c, i) => ({ index: i, heading: c.heading, text: c.text, characters: c.text.length, estimatedTokens: Math.ceil(c.text.length / 4) }));
}

/* Fetching (injectable for tests) */
async function fetchPage(url, options) {
  const opts = options || {};
  const doFetch = opts.fetch || globalThis.fetch;
  if (!doFetch) throw new Error('fetch is not available in this Node version');
  const timeoutMs = opts.timeoutMs || 15000;
  const maxBytes = opts.maxBytes || 2_000_000;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await doFetch(url, { redirect: 'follow', signal: ctrl.signal, headers: { 'user-agent': opts.userAgent || 'WM-2/1.0 (+https://github.com/tunnabri-ops/WM-2)', accept: 'text/html,application/xhtml+xml,text/plain;q=0.8' } });
    const contentType = (res.headers && res.headers.get && res.headers.get('content-type')) || '';
    const body = await res.text();
    if (body.length > maxBytes) throw new Error(`page too large (${body.length} bytes, limit ${maxBytes})`);
    return { url: res.url || url, status: res.status, ok: res.ok, contentType, html: body };
  } finally { clearTimeout(timer); }
}
async function scrape(url, options) {
  const opts = options || {};
  if (opts.respectRobots !== false) {
    try {
      const origin = new URL(url).origin;
      const robots = await fetchPage(origin + '/robots.txt', { ...opts, timeoutMs: Math.min(opts.timeoutMs || 15000, 8000) });
      if (robots.ok && !robotsAllows(robots.html, url, opts.agent)) {
        return { url, blockedByRobots: true, markdown: '', metadata: {}, links: [], images: [], stats: stats('') };
      }
    } catch { /* no robots.txt reachable: proceed */ }
  }
  const page = await fetchPage(url, opts);
  if (!page.ok) throw new Error(`HTTP ${page.status} for ${url}`);
  if (!/html|xml|text/i.test(page.contentType || 'text/html')) throw new Error(`unsupported content type: ${page.contentType}`);
  return { url: page.url, status: page.status, blockedByRobots: false, ...convert(page.html, page.url, opts) };
}
async function crawl(startUrl, options) {
  const opts = options || {};
  const maxPages = Math.min(Math.max(opts.maxPages || 10, 1), 100);
  const maxDepth = opts.maxDepth == null ? 1 : opts.maxDepth;
  const delayMs = opts.delayMs == null ? 250 : opts.delayMs;
  const seen = new Set();
  let frontier = [{ url: normalizeUrl(startUrl), depth: 0 }];
  const pages = [], errors = [];
  while (frontier.length && pages.length + errors.length < maxPages) {
    const next = [];
    for (const item of frontier) {
      if (pages.length + errors.length >= maxPages) break;
      if (seen.has(item.url)) continue;
      seen.add(item.url);
      try {
        const result = await scrape(item.url, opts);
        if (result.blockedByRobots) { errors.push({ url: item.url, error: 'blocked by robots.txt' }); continue; }
        pages.push({ url: result.url, depth: item.depth, title: result.metadata.title || '', markdown: result.markdown, stats: result.stats });
        if (item.depth < maxDepth) {
          const plan = planCrawl(startUrl, result.links.map(l => ({ url: l.url, depth: item.depth + 1 })), { maxPages: 500, maxDepth, exclude: opts.exclude });
          for (const q of plan.queue.slice(1)) if (!seen.has(q.url)) next.push(q);
        }
      } catch (e) { errors.push({ url: item.url, error: String(e && e.message || e) }); }
      if (delayMs) await new Promise(r => setTimeout(r, delayMs));
    }
    frontier = next;
  }
  return { startUrl, pages, errors, totalWords: pages.reduce((a, p) => a + p.stats.words, 0) };
}
async function mapSite(startUrl, options) {
  const opts = options || {};
  const origin = new URL(startUrl).origin;
  const found = new Map();
  const sources = [];
  for (const candidate of [origin + '/sitemap.xml', origin + '/sitemap_index.xml']) {
    try {
      const res = await fetchPage(candidate, opts);
      if (!res.ok) continue;
      const parsed = parseSitemap(res.html);
      sources.push({ source: candidate, count: parsed.urls.length, isIndex: parsed.isIndex });
      for (const u of parsed.urls) if (!found.has(normalizeUrl(u))) found.set(normalizeUrl(u), u);
      if (parsed.urls.length && !parsed.isIndex) break;
    } catch { /* try next */ }
  }
  try {
    const home = await scrape(startUrl, opts);
    sources.push({ source: startUrl, count: home.links.length, isIndex: false });
    for (const l of home.links) if (!found.has(normalizeUrl(l.url))) found.set(normalizeUrl(l.url), l.url);
  } catch (e) { sources.push({ source: startUrl, count: 0, error: String(e && e.message || e) }); }
  return { startUrl, urls: [...found.values()], sources };
}

module.exports = { decodeEntities, stripTags, absolutize, normalizeUrl, extractMetadata, cleanHtml, mainContent, htmlToMarkdown, extractLinks, extractImages, stats, convert, parseRobots, robotsAllows, parseSitemap, planCrawl, chunkMarkdown, fetchPage, scrape, crawl, mapSite };
