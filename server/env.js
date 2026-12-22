// One place for reading text variables from the Cloudflare env (Pages project and the admin Cron worker).
// Values pasted into the dashboard often carry a trailing newline or spaces (21.10: Google rejected such a client_id),
// so every text value is trimmed. Bindings (DB) and missing names are left as they are; a missing text value reads as ''.
export const envStr = (env, name) => {
  const v = env && env[name];
  return typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim();
};
