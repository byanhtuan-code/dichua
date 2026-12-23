// Serves the studio and turns the pictures it sends into films.
//   node tools/trailer/serve.mjs [--port 8850]

import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const port = +(process.argv[process.argv.indexOf('--port') + 1] || 0) || 8850;
const takes = join(root, 'build/film/takes');
mkdirSync(takes, { recursive: true });
mkdirSync(join(root, 'build/film/stills'), { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.avif': 'image/avif', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml' };
const find = (path) => {
  const p = normalize(decodeURIComponent(path)).replace(/^[\\/]+/, '');
  if (p.split(sep).includes('..')) return null;
  const from = p === '' ? 'tools/trailer/studio/index.html' : p.startsWith('studio') ? join('tools/trailer', p) : p.startsWith('pkg') ? join('build/film', p) : p.startsWith('sets') ? join('build/film', p) : join('web', p);
  return join(root, from);
};
const reels = new Map();
const reel = (id, w, h, fps) => {
  let r = reels.get(id);
  if (!r) {
    // Ten bits, all the colour, hardly any loss: good enough to grade from.
    const p = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgbaf16le', '-s', `${w}x${h}`, '-r', String(fps), '-i', '-',
      '-vf', 'scale=in_range=full:out_range=full:out_color_matrix=bt709:flags=accurate_rnd+full_chroma_int+full_chroma_inp,format=yuv444p10le', '-c:v', 'libx265', '-preset', 'veryfast', '-crf', '8',
      '-x265-params', 'log-level=error:range=full:colorprim=bt709:transfer=bt709:colormatrix=bt709', '-color_range', 'pc', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', join(takes, `${id}.mkv`)], { stdio: ['pipe', 'inherit', 'inherit'] });
    r = { p, done: new Promise((ok) => p.on('close', ok)) };
    reels.set(id, r);
  }
  return r;
};
/** A picture is 16 MB. In one piece Windows sometimes refuses it when memory is short, in small ones it does not. */
const feed = (to, body) => new Promise((ok, no) => {
  const PIECE = 1 << 20;
  let at = 0;
  const end = (f, x) => { to.off('error', failed); to.off('drain', on); f(x); };
  const failed = (e) => end(no, e);
  const on = () => {
    while (at < body.length) {
      const more = to.write(body.subarray(at, at + PIECE));
      at += PIECE;
      if (!more) { to.once('drain', on); return; }
    }
    end(ok);
  };
  to.on('error', failed);
  on();
});
// An encoder that gives up must not take the others with it: the request that fed it fails instead.
process.on('uncaughtException', (e) => console.error('serve:', e.message));
createServer(async (q, a) => {
  const u = new URL(q.url, 'http://localhost');
  try {
    if (q.method === 'POST') {
      const id = (u.searchParams.get('id') ?? '').replace(/[^\w.-]/g, '');
      const parts = [];
      for await (const c of q) parts.push(c);
      const body = Buffer.concat(parts);
      if (u.pathname === '/frame') {
        const [w, h, fps] = ['w', 'h', 'fps'].map((k) => +u.searchParams.get(k));
        if (body.length !== w * h * 8) throw new Error(`expected ${w}x${h}, got ${body.length} bytes`);
        const r = reel(id, w, h, fps);
        try { await feed(r.p.stdin, body); } catch (e) { reels.delete(id); r.p.kill(); throw e; }
      } else if (u.pathname === '/still') {
        const [w, h] = ['w', 'h'].map((k) => +u.searchParams.get(k));
        const p = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgbaf16le', '-s', `${w}x${h}`, '-i', '-', '-frames:v', '1', '-q:v', '2', join(root, 'build/film/stills', `${id}.jpg`)], { stdio: ['pipe', 'inherit', 'inherit'] });
        p.stdin.end(body);
        await new Promise((ok) => p.on('close', ok));
      } else if (u.pathname === '/set') {
        mkdirSync(join(root, 'build/film/sets'), { recursive: true });
        writeFileSync(join(root, 'build/film/sets', `${id}.world`), body);
      } else if (u.pathname === '/done') {
        writeFileSync(join(takes, `${id}.json`), body);
        const r = reels.get(id);
        reels.delete(id);
        if (r) { r.p.stdin.end(); const code = await r.done; if (code) throw new Error(`ffmpeg ended with ${code}`); }
      }
      return a.writeHead(200).end('ok');
    }
    const f = find(u.pathname);
    if (!f || !existsSync(f) || !statSync(f).isFile()) return a.writeHead(404).end();
    a.writeHead(200, { 'content-type': types[extname(f)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    createReadStream(f).pipe(a);
  } catch (e) { a.writeHead(500).end(String(e.message)); }
}).on('error', (e) => { console.error(e); process.exit(1); }).listen(port, '127.0.0.1', () => console.log(`studio at http://localhost:${port}/`));
