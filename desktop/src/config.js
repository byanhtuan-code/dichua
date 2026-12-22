'use strict';
// Where the window points and where updates come from. Order: command line, environment, userData/config.json, built-in default.
//   --url=https://example.invalid   POKETIDE_URL=...          {"url": "..."}
//   --update-url=https://.../desktop/               POKETIDE_UPDATE_URL=...   {"updateUrl": "..."}
// Only the exact prod and preprod origins are accepted. Plain http on this machine is accepted only when the caller passes
// dev: true, which main.js derives from !app.isPackaged; nothing on the command line, in the environment or in config.json
// can turn it on in a release build.
const fs = require('fs');
const path = require('path');

const DEFAULT_URL = 'https://poketide.com/';
const ALLOWED_ORIGINS = Object.freeze(['https://poketide.com', 'https://example.invalid']);

function arg(argv, name) {
  const p = '--' + name + '=';
  const hit = argv.find(a => typeof a === 'string' && a.startsWith(p));
  return hit ? hit.slice(p.length) : '';
}

function isLoopback(u) {
  return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
}

// An allowed URL (normalised href) or null.
function cleanUrl(value, { dev = false } = {}) {
  if (!value) return null;
  try {
    const u = new URL(String(value).trim());
    if (u.username || u.password) return null;
    if (u.protocol === 'https:' && ALLOWED_ORIGINS.includes(u.origin)) return u.href;
    if (dev && isLoopback(u)) return u.href;
    return null;
  } catch (e) { return null; }
}

function readFileConfig(userData) {
  try {
    const raw = fs.readFileSync(path.join(userData, 'config.json'), 'utf8');
    const j = JSON.parse(raw);
    return j && typeof j === 'object' ? j : {};
  } catch (e) { return {}; }
}

function load({ argv, env, userData, packagedUpdateUrl, dev = false }) {
  const o = { dev: dev === true };
  const file = readFileConfig(userData);
  const url = cleanUrl(arg(argv, 'url'), o) || cleanUrl(env.POKETIDE_URL, o) || cleanUrl(file.url, o) || DEFAULT_URL;
  const updateUrl = cleanUrl(arg(argv, 'update-url'), o) || cleanUrl(env.POKETIDE_UPDATE_URL, o) || cleanUrl(file.updateUrl, o) ||
    cleanUrl(packagedUpdateUrl, o) || '';
  return { url, origin: new URL(url).origin, protocol: new URL(url).protocol, updateUrl };
}

module.exports = { load, cleanUrl, DEFAULT_URL, ALLOWED_ORIGINS };
