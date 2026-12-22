import { nickProblem } from './nick.js';

// Passwords use 8-256 Unicode code points, at most 1024 UTF-8 bytes; never trim a password.
const encoder = new TextEncoder();
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 256;
export const PASSWORD_MAX_BYTES = 1024;

export function loginKey(value) {
  if (typeof value !== 'string' || nickProblem(value)) return null;
  // The nickname character/length/content policy is shared; the login is a separate identifier.
  return value.toLowerCase();
}

export function passwordProblem(value) {
  if (typeof value !== 'string') return 'format';
  const count = Array.from(value).length;
  if (count < PASSWORD_MIN || count > PASSWORD_MAX || encoder.encode(value).length > PASSWORD_MAX_BYTES) return 'length';
  return null;
}

export function registrationInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const login = loginKey(body.login);
  if (!login || passwordProblem(body.password) || body.password !== body.confirmPassword) return null;
  return { login, password: body.password };
}
