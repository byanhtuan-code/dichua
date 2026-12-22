import { bannerWindow } from '../../../server/limited-window.js';
// The rules themselves are the client's single source (js/data/limited-mega.js). It is loaded here for the same
// reason js/systems/limited-merge.js is: the endpoint answers with the fingerprint of those exact thresholds, so a
// page running different rules refuses to pull before anything is spent (F-4). Importing the file has no effect on
// the client bundle; the page loads it as an ordinary script.
import '../../../js/systems/limited-merge.js';
import '../../../js/data/mega-pack3-release.js';
import '../../../js/data/limited-mega.js';

// Public read-only banner window: no D1, no account, no cache. The client refuses paid pulls unless this answers live.
export const onRequestGet = ({ env }) => {
  const state = bannerWindow(env);
  const rules = globalThis.LimitedMerge ? globalThis.LimitedMerge.rulesFingerprint(globalThis.LIMITED_MEGA) : '';
  return new Response(JSON.stringify({ ...state, rules }), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store, max-age=0'
    }
  });
};
