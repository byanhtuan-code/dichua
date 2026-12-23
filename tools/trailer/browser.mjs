// A browser of our own, without a window, driven over the DevTools protocol.
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
const BROWSER = process.env.BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function launch({ port = 9333, profile, args = [], size = [1600, 900], headless = true } = {}) {
  mkdirSync(profile, { recursive: true });
  const p = spawn(BROWSER, [headless ? '--headless=new' : '', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-extensions',
    '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--force-device-scale-factor=1',
    '--enable-gpu', '--ignore-gpu-blocklist', '--force_high_performance_gpu', `--window-size=${size.join(',')}`, ...args, 'about:blank'].filter(Boolean), { stdio: 'ignore' });
  let v;
  for (let i = 0; i < 100; i++) { try { v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); break; } catch { await sleep(100); } }
  if (!v) throw new Error('The browser did not start');
  const ws = new WebSocket(v.webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
  let id = 0; const wait = new Map(), ears = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { const w = wait.get(m.id); wait.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); } else for (const f of ears) f(m); };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { const i = ++id; wait.set(i, { ok, no }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
  const page = async (url) => {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', newWindow: false });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const log = [];
    ears.push((m) => { if (m.sessionId !== sessionId) return;
      if (m.method === 'Runtime.consoleAPICalled') log.push(`${m.params.type}: ${m.params.args.map((a) => a.value ?? a.description).join(' ')}`);
      if (m.method === 'Runtime.exceptionThrown') log.push('EXCEPTION ' + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text));
      if (m.method === 'Log.entryAdded') log.push(`${m.params.entry.level}: ${m.params.entry.text} ${m.params.entry.url ?? ''}`); });
    const s = (method, params) => send(method, params, sessionId);
    await s('Runtime.enable'); await s('Log.enable'); await s('Page.enable');
    await s('Emulation.setDeviceMetricsOverride', { width: size[0], height: size[1], deviceScaleFactor: 1, mobile: false });
    const run = async (expression, timeout) => { const r = await s('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true, timeout }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
    const until = async (expr, ms = 30000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await run(expr)) return true; } catch {} await sleep(100); } throw new Error('timed out: ' + expr); };
    const shot = async (file, format = 'png') => writeFileSync(file, Buffer.from((await s('Page.captureScreenshot', { format, quality: format === 'jpeg' ? 90 : undefined })).data, 'base64'));
    if (url) await s('Page.navigate', { url });
    return { send: s, run, until, shot, log, go: (u) => s('Page.navigate', { url: u }), close: () => send('Target.closeTarget', { targetId }) };
  };
  return { page, send, pid: p.pid, close: async () => { try { await send('Browser.close'); } catch {} await sleep(300); try { p.kill(); } catch {} } };
}
