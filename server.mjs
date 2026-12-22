import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 8080;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.bin': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8'
};

const BLOCKED_PREFIX = ['/server/', '/functions/', '/migrations/', '/workers/', '/.git/', '/desktop/'];
const BLOCKED_EXACT = new Set(['/server.mjs', '/Dockerfile', '/package.json', '/.dockerignore', '/.gitignore']);
const LANG_RE = /^\/(en|es|pt|ru|fr|de|vi)(\/|$)/;

function sendFile(res, filePath, method) {
  const ext = path.extname(filePath).toLowerCase();
  const isNoCache = ext === '.html' || filePath.endsWith('sw.js') || filePath.endsWith('version.json') || filePath.endsWith('public-flags.json');
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': isNoCache ? 'no-cache, must-revalidate' : 'public, max-age=86400',
    'Content-Security-Policy': "frame-ancestors 'self' https://web.telegram.org https://webk.telegram.org https://weba.telegram.org"
  };
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    headers['Content-Length'] = stat.size;
    res.writeHead(200, headers);
    if (method === 'HEAD') { res.end(); return; }
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  const method = req.method || 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end('{"ok":false,"offline":true}');
    return;
  }

  let pathname = '/';
  try {
    const u = new URL(req.url || '/', 'http://localhost');
    pathname = decodeURIComponent(u.pathname);
  } catch {
    res.writeHead(400); res.end('Bad request'); return;
  }

  if (pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
    return;
  }

  if (pathname.startsWith('/api/') || pathname === '/api' || pathname.startsWith('/admin')) {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end('{"ok":false,"offline":true}');
    return;
  }

  if (pathname.startsWith('/t/') && pathname.length > 3) {
    const nick = encodeURIComponent(pathname.slice(3));
    res.writeHead(302, { Location: `/?t=${nick}` });
    res.end();
    return;
  }

  if (LANG_RE.test(pathname)) {
    const stripped = pathname.replace(LANG_RE, '/');
    pathname = stripped === '/' ? '/index.html' : stripped;
  }

  if (pathname === '/') pathname = '/index.html';

  if (BLOCKED_EXACT.has(pathname) || BLOCKED_PREFIX.some(p => pathname.startsWith(p)) || pathname.includes('/.')) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Forbidden');
    return;
  }

  const resolved = path.resolve(ROOT, '.' + pathname);
  if (!resolved.startsWith(ROOT + path.sep) && resolved !== ROOT) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Forbidden');
    return;
  }

  fs.stat(resolved, (err, stat) => {
    if (!err && stat.isDirectory()) {
      sendFile(res, path.join(resolved, 'index.html'), method);
    } else if (!err && stat.isFile()) {
      sendFile(res, resolved, method);
    } else {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`PokeTide static server running on http://0.0.0.0:${PORT}`);
});