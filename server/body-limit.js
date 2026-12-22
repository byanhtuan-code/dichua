// Request body reader with a hard byte bound (security review 1.44 F7). request.text() buffers the whole body before
// any limit can be checked, so a large body sent without Content-Length (or with a false one) still costs its full
// size in memory. This reader stops pulling and cancels the stream once the bound is passed.
// The callers' limits are UTF-16 lengths (string.length). A string of N UTF-16 units encodes to at most 3N UTF-8
// bytes, so reading at most 3 * maxUnits bytes and then applying the caller's own length check keeps every
// previously accepted body accepted (old clients unchanged) while memory stays bounded by 3 * maxUnits.
export const MAX_UTF8_PER_UNIT = 3;

/* Returns decoded text or null above maxBytes. A tee branch ignores the declared length to preserve the
   probe's actual-body check, and cannot wait for cancellation while the original branch is unread. */
export async function boundedText(request, maxUnits, { maxBytes = maxUnits * MAX_UTF8_PER_UNIT, teeBranch = false } = {}) {
  const declared = Number(request.headers.get('Content-Length'));
  if (!teeBranch && Number.isFinite(declared) && declared > maxBytes) return null;
  const reader = request.body && request.body.getReader();
  if (!reader) return '';
  const chunks = []; let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > maxBytes) {
      const cancellation = reader.cancel().catch(() => {});
      if (!teeBranch) await cancellation;
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}
