// Chạy: node server.js  (Node 18 trở lên, không cần cài thêm gì)
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const UA = 'TruyenReader/1.0';
const cache = new Map();

function send(res, code, type, body) {
  res.writeHead(code, { 'Content-Type': type });
  res.end(body);
}

// MangaDex yêu cầu báo cáo chất lượng máy chủ ảnh MangaDex@Home
function report(url, success, bytes, start, cached) {
  if (!url.hostname.endsWith('.mangadex.network')) return;
  fetch('https://api.mangadex.network/report', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
    body: JSON.stringify({ url: url.href, success, bytes, duration: Date.now() - start, cached })
  }).catch(() => {});
}

http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://localhost');
    if (req.method !== 'GET') return send(res, 405, 'text/plain', 'Method not allowed');

    if (u.pathname.startsWith('/api/')) {
      const route = u.pathname.slice(4);
      if (!/^\/(manga|at-home|chapter|statistics)(\/|$)/.test(route)) return send(res, 403, 'text/plain', 'Forbidden');
      const key = route + u.search;
      const hit = cache.get(key);
      if (hit && hit.until > Date.now()) return send(res, 200, 'application/json', hit.body);
      const r = await fetch('https://api.mangadex.org' + key, { headers: { 'User-Agent': UA } });
      const body = await r.text();
      if (r.ok) {
        if (cache.size > 500) cache.clear();
        cache.set(key, { body, until: Date.now() + 5 * 60 * 1000 });
      }
      return send(res, r.status, 'application/json', body);
    }

    if (u.pathname === '/img') {
      const target = new URL(u.searchParams.get('u'));
      const host = target.hostname;
      const allowed = target.protocol === 'https:' &&
        (host === 'uploads.mangadex.org' || host.endsWith('.mangadex.network'));
      if (!allowed) return send(res, 403, 'text/plain', 'Forbidden');
      const start = Date.now();
      try {
        const r = await fetch(target, { headers: { 'User-Agent': UA } });
        const buf = Buffer.from(await r.arrayBuffer());
        report(target, r.ok, buf.length, start, (r.headers.get('x-cache') || '').startsWith('HIT'));
        res.writeHead(r.status, {
          'Content-Type': r.headers.get('content-type') || 'image/jpeg',
          'Cache-Control': 'public, max-age=86400'
        });
        return res.end(buf);
      } catch (e) {
        report(target, false, 0, start, false);
        throw e;
      }
    }

    send(res, 200, 'text/html; charset=utf-8', fs.readFileSync(path.join(__dirname, 'index.html')));
  } catch (e) {
    send(res, 502, 'text/plain', 'Proxy error');
  }
}).listen(PORT, () => console.log('Mở http://localhost:' + PORT));
