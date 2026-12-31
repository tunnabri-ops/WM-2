'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const core = require('./core');

const PORT = Number(process.env.PORT || 4172);
const HOST = process.env.HOST || '127.0.0.1';

function send(res, code, body, type) {
  res.writeHead(code, { 'content-type': type || 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 3_000_000) { reject(new Error('body too large')); req.destroy(); } });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch { reject(new Error('invalid JSON body')); } });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'GET' && url.pathname === '/') {
      return send(res, 200, fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8'), 'text/html; charset=utf-8');
    }
    if (req.method === 'GET' && url.pathname === '/api/health') return send(res, 200, { ok: true, tool: 'WM-2', version: '1.0.0' });
    if (req.method !== 'POST') return send(res, 404, { error: 'not found' });
    const body = await readBody(req);
    if (url.pathname === '/api/convert') {
      if (!body.html) return send(res, 400, { error: 'html is required' });
      return send(res, 200, core.convert(String(body.html), body.baseUrl || '', { fullPage: !!body.fullPage }));
    }
    if (url.pathname === '/api/scrape') {
      if (!/^https?:\/\//i.test(body.url || '')) return send(res, 400, { error: 'a valid http(s) url is required' });
      return send(res, 200, await core.scrape(body.url, { fullPage: !!body.fullPage }));
    }
    if (url.pathname === '/api/map') {
      if (!/^https?:\/\//i.test(body.url || '')) return send(res, 400, { error: 'a valid http(s) url is required' });
      return send(res, 200, await core.mapSite(body.url));
    }
    if (url.pathname === '/api/chunk') {
      if (!body.markdown) return send(res, 400, { error: 'markdown is required' });
      return send(res, 200, { chunks: core.chunkMarkdown(String(body.markdown), { maxChars: body.maxChars, overlap: body.overlap }) });
    }
    return send(res, 404, { error: 'not found' });
  } catch (e) {
    return send(res, 500, { error: String(e && e.message || e) });
  }
});

if (require.main === module) {
  server.listen(PORT, HOST, () => console.log(`WM-2 studio at http://${HOST}:${PORT}`));
}
module.exports = server;
