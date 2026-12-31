'use strict';
/* Minimal MCP stdio server (JSON-RPC 2.0, newline-delimited). */
const readline = require('node:readline');
const core = require('./core');

const TOOLS = [
  { name: 'convert_html', description: 'Convert an HTML string to clean Markdown with metadata, links and stats.', inputSchema: { type: 'object', properties: { html: { type: 'string' }, baseUrl: { type: 'string' }, fullPage: { type: 'boolean' } }, required: ['html'] } },
  { name: 'scrape_url', description: 'Fetch one public http(s) page (robots.txt respected) and return clean Markdown.', inputSchema: { type: 'object', properties: { url: { type: 'string' }, fullPage: { type: 'boolean' } }, required: ['url'] } },
  { name: 'map_site', description: 'List a site URLs from its sitemap and homepage links.', inputSchema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] } },
  { name: 'chunk_markdown', description: 'Split Markdown into heading-aware chunks for RAG.', inputSchema: { type: 'object', properties: { markdown: { type: 'string' }, maxChars: { type: 'number' }, overlap: { type: 'number' } }, required: ['markdown'] } },
  { name: 'robots_check', description: 'Check whether a robots.txt text allows a URL.', inputSchema: { type: 'object', properties: { robotsTxt: { type: 'string' }, url: { type: 'string' }, agent: { type: 'string' } }, required: ['robotsTxt', 'url'] } },
];

async function callTool(name, args) {
  args = args || {};
  if (name === 'convert_html') return core.convert(String(args.html || ''), args.baseUrl || '', { fullPage: !!args.fullPage });
  if (name === 'scrape_url') {
    if (!/^https?:\/\//i.test(args.url || '')) throw new Error('a valid http(s) url is required');
    return core.scrape(args.url, { fullPage: !!args.fullPage });
  }
  if (name === 'map_site') {
    if (!/^https?:\/\//i.test(args.url || '')) throw new Error('a valid http(s) url is required');
    return core.mapSite(args.url);
  }
  if (name === 'chunk_markdown') return { chunks: core.chunkMarkdown(String(args.markdown || ''), { maxChars: args.maxChars, overlap: args.overlap }) };
  if (name === 'robots_check') return { allowed: core.robotsAllows(String(args.robotsTxt || ''), args.url, args.agent) };
  throw new Error('unknown tool: ' + name);
}

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', async line => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  const reply = result => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\n');
  const fail = (code, message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code, message } }) + '\n');
  try {
    if (msg.method === 'initialize') reply({ protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'wm-2', version: '1.0.0' } });
    else if (msg.method === 'notifications/initialized') { /* no reply */ }
    else if (msg.method === 'tools/list') reply({ tools: TOOLS });
    else if (msg.method === 'tools/call') {
      const result = await callTool(msg.params.name, msg.params.arguments);
      reply({ content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] });
    } else if (msg.id != null) fail(-32601, 'method not found: ' + msg.method);
  } catch (e) { fail(-32000, String(e && e.message || e)); }
});
