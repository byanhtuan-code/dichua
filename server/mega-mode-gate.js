import { boundedText } from './body-limit.js';

/* Mega mode is a solo mode with its own record: the server accepts its save only while the mode is switched on, and it
   never ranks its run. Only the request that carries the claim is tagged (the save that holds the pending marker, and a
   run that says it is a Mega run), so ordinary saves, Daily, gifts, promo, Limited and ordinary runs are never touched
   by this gate even while a claim is open. */
export const megaModeEnabled = env => env?.MEGA_MODE_ENABLED === true || env?.MEGA_MODE_ENABLED === 'true';
export const megaModeTagged = body => body?.runMode === 'mega' || !!body?.save && Object.hasOwn(body.save, 'megaModePending');

// T117 #1755 P2: room for the fields of a PUT /api/save body around the save (rev, a2, uploadId up to 64 characters, gen, runMode,
// deviceChoice, a claim's receipt keys). The save itself stays limited to 512 KiB by the save handler (MAX_SAVE_BYTES).
export const SAVE_ENVELOPE_BYTES = 4096;

/* Preserve the middleware's decoded UTF-8 byte limits for API POST/PUT/PATCH:
   /api/save: 512 KiB + SAVE_ENVELOPE_BYTES, also the save handler's envelope limit.
   /api/run: 512 KiB + 64 B here; the handler's 32 Ki UTF-16 unit limit preserves its flag-dependent error.
   /api/solo-run: 8 MiB here; the handler enforces a 1792 KiB command and a 1 MiB snapshot.
   All other API paths: the existing 512 KiB + 64 B fallback; smaller endpoint limits still apply.
   Allow three extra raw bytes for the UTF-8 BOM that both text decoders strip before the byte check. */
export async function megaModeGate(request, env) {
  const path = new URL(request.url).pathname;
  if (!path.startsWith('/api/') || !['POST', 'PUT', 'PATCH'].includes(request.method) || !request.body) return null;
  let body;
  try {
    const limit = path === '/api/solo-run' ? 8 * 1024 * 1024 : 512 * 1024 + (path === '/api/save' ? SAVE_ENVELOPE_BYTES : 64);
    const text = await boundedText(request.clone(), limit, { maxBytes: limit + 3, teeBranch: true });
    if (text === null || new TextEncoder().encode(text).length > limit) return Response.json({ error: 'too-large' }, { status: 413 });
    body = JSON.parse(text);
  } catch { return null; }
  if (!megaModeTagged(body)) return null;
  // Off means off: the record of a Mega run is refused, and the client then settles the claim on its own (the ordinary
  // progress of the account is never refused, because an ordinary request carries no tag).
  if (!megaModeEnabled(env)) return Response.json({ error: 'mega-mode-disabled' }, { status: 403 });
  if (!['/api/save', '/api/run'].includes(path)) return Response.json({ error: 'mega-mode-solo-only' }, { status: 409 });
  return null;
}
