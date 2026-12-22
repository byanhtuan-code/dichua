// Independent WebCrypto primitives only; no session, database, endpoint or external request.
// ASSUMPTION: Workers' documented runtime must be measured before rollout. This is not a CPU acceptance.
export const PASSWORD_ITERATIONS = 100000;
export const PASSWORD_SCHEME = 'pbkdf2-sha256-v1';
const encoder = new TextEncoder();
const HEX_32 = /^[a-f0-9]{64}$/;
const HEX_16 = /^[a-f0-9]{32}$/;
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
const unhex = value => Uint8Array.from(value.match(/../g), b => parseInt(b, 16));
const randomHex = size => hex(crypto.getRandomValues(new Uint8Array(size)));

// Fixed-size byte comparison has no data-dependent early return. JS engine timing is not guaranteed.
export function equalDigest(a, b) {
  if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array) || a.length !== 32 || b.length !== 32) return false;
  let different = 0;
  for (let i = 0; i < 32; i++) different |= a[i] ^ b[i];
  return different === 0;
}

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(salt), iterations }, key, 256));
}

export async function passwordRecord(password) {
  if (typeof password !== 'string') throw new TypeError('PASSWORD_INPUT');
  const salt = randomHex(16);
  return { scheme: PASSWORD_SCHEME, iterations: PASSWORD_ITERATIONS, salt, hash: hex(await derive(password, salt, PASSWORD_ITERATIONS)) };
}

// A missing/corrupt record still performs one full derivation; malformed HTTP input is rejected separately.
export async function verifyPassword(password, record) {
  const valid = record?.scheme === PASSWORD_SCHEME && record?.iterations === PASSWORD_ITERATIONS && HEX_16.test(record?.salt) && HEX_32.test(record?.hash);
  const salt = valid ? record.salt : '00'.repeat(16);
  const expected = valid ? unhex(record.hash) : new Uint8Array(32);
  const candidate = await derive(typeof password === 'string' ? password : '', salt, PASSWORD_ITERATIONS);
  const matches = equalDigest(candidate, expected);
  return !!valid && matches;
}

export function newRecoveryCode() {
  // 256 random bits; displayed only by future authenticated handlers, never logged here.
  return randomHex(32);
}

export async function recoveryDigest(login, code) {
  if (typeof login !== 'string' || !HEX_32.test(code)) return null;
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode('poketide:password-recovery:v1\0' + login + '\0' + code))));
}

export async function verifyRecoveryCode(login, code, storedHash) {
  const digest = await recoveryDigest(login, code);
  const valid = digest !== null && HEX_32.test(storedHash);
  const matches = equalDigest(digest ? unhex(digest) : new Uint8Array(32), valid ? unhex(storedHash) : new Uint8Array(32));
  return !!valid && matches;
}
