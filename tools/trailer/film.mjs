// Films shots of studio/shots.js.
//   node tools/trailer/film.mjs open wide …        in full quality
//   node tools/trailer/film.mjs --draft open       small and quick
//   node tools/trailer/film.mjs --still 1.5 open   one picture, at 1.5 s
//   node tools/trailer/film.mjs --strip 6 open     six pictures on one sheet
//   node tools/trailer/film.mjs --keep colony      a match of studio/matches.js for play.mjs
//   node tools/trailer/film.mjs --list
// Needs sh tools/trailer/build.sh first, ffmpeg, and a browser with WebGPU (BROWSER).

import { launch } from './browser.mjs';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); return i < 0 ? false : (args.splice(i, 1), true); };
const value = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args.splice(i, 2)[1]; };
const draft = flag('--draft'), list = flag('--list'), keep = flag('--keep'), still = value('--still'), strip = +value('--strip', 0), js = value('--eval'), port = +value('--port', 8850), looks = value('--looks'), jobs = +value('--jobs', 1), every = +value('--every', 1);
const [w, h] = (value('--size', draft ? '960x540' : '1920x1080')).split('x').map(Number);

const stills = join(here, '../../build/film/stills');
const sheet = (name, n) => {
  const all = readdirSync(stills).filter((f) => f.startsWith(name + '_') && f.endsWith('.jpg')).sort((a, b) => parseFloat(a.slice(name.length + 1)) - parseFloat(b.slice(name.length + 1)));
  const cols = n > 4 ? 3 : 2;
  spawnSync('ffmpeg', ['-v', 'error', '-y', ...all.flatMap((f) => ['-i', join(stills, f)]), '-filter_complex', all.map((_, i) => `[${i}:v]scale=640:-2[s${i}];`).join('') + all.map((_, i) => `[s${i}]`).join('') + `concat=n=${all.length}:v=1,tile=${cols}x${Math.ceil(all.length / cols)}:padding=4`, '-frames:v', '1', '-q:v', '3', join(stills, '..', `strip_${name}.jpg`)], { stdio: 'inherit' });
};
if (strip) for (const n of args) for (const f of existsSync(stills) ? readdirSync(stills) : []) if (f.startsWith(n + '_')) rmSync(join(stills, f));
const server = spawn(process.execPath, [join(here, 'serve.mjs'), '--port', String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok) => server.stdout.once('data', ok));
const b = await launch({ port: port + 1000, profile: join(tmpdir(), `instar-film-${port}`), size: [w, h] });
let bad = 0;
const tried = new Map();
try {
  const worker = async (queue) => {
    const p = await b.page(`http://localhost:${port}/`);
    await p.until('window.studio');
    const missing = await p.run(`size(${w},${h}); open_(${w},${h}).then(async (m) => { await reload(); return m.join(', ') })`);
    if (missing) console.log('missing:', missing);
    if (js) { console.log(JSON.stringify(await p.run(js))); return; }
    if (list) { console.log((await p.run('reload()')).join('\n')); return; }
    while (queue.length) {
      const name = queue.shift();
      tried.set(name, (tried.get(name) ?? 0) + 1);
      const over = { ...(looks ? { looks: +looks } : draft ? { looks: 12 } : {}) };
      try {
        const r = await p.run(keep ? `keep(${JSON.stringify(name)})` : strip ? `snap(${JSON.stringify(name)}, ${strip}, ${JSON.stringify(over)})` : still === undefined ? `film(${JSON.stringify(name)}, ${JSON.stringify({ over, every, id: draft ? name + '.draft' : name })})` : `snap(${JSON.stringify(name)}, ${JSON.stringify(String(still).split(',').map(Number))}, ${JSON.stringify(over)})`);
        console.log(name, JSON.stringify(r));
        if (strip) sheet(name, strip);
      } catch (e) {
        console.log(name, 'FAILED', e.message);
        if (tried.get(name) < 3) queue.push(name); else bad++;
      }
      const l = p.log.splice(0).filter((x) => /^(error|EXC|log)/.test(x));
      if (l.length) console.log(l.slice(0, 8).join('\n'));
    }
  };
  const queue = [...args];
  await Promise.all(Array.from({ length: list || js ? 1 : Math.min(jobs, Math.max(queue.length, 1)) }, () => worker(queue)));
} catch (e) { bad++; console.log('FAILED', e.message); } finally { await b.close(); server.kill(); }
process.exit(bad ? 1 : 0);
