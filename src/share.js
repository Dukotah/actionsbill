// URL-hash permalink codec for the calculator state. Pure logic, no DOM.
//
// The whole distribution plan hinges on being able to share a computed bill as
// a link with the numbers baked in. We serialize the state (plan, repo, seats,
// workflows) into a compact URL-safe string and hydrate it back on load. Any
// malformed input falls back to null so the caller can use defaults — the same
// defensive posture as the rest of the tool (never throw on bad input).

const OS_CODES = { linux: 'l', windows: 'w', macos: 'm' };
const OS_BY_CODE = { l: 'linux', w: 'windows', m: 'macos' };
const PLAN_CODES = { free: 'f', team: 't', enterprise: 'e' };
const PLAN_BY_CODE = { f: 'free', t: 'team', e: 'enterprise' };

/** base64url encode a UTF-8 string (browser + Node both have btoa). */
function b64urlEncode(str) {
  const b64 = btoa(unescape(encodeURIComponent(str)));
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** base64url decode back to a UTF-8 string; throws on garbage. */
function b64urlDecode(str) {
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  return decodeURIComponent(escape(atob(b64)));
}

function num(n, fallback = 0) {
  const v = Number(n);
  return Number.isFinite(v) ? v : fallback;
}

/**
 * Serialize state to a compact hash payload (without the leading '#').
 * Shape (JSON, then base64url): { p, r, s, w: [[name, min, rpd, osCode, jobs]] }
 */
export function encodeState(state) {
  const s = state || {};
  const workflows = Array.isArray(s.workflows) ? s.workflows : [];
  const payload = {
    p: PLAN_CODES[s.plan] || 'f',
    r: s.isPrivate === false ? 0 : 1,
    s: Math.max(1, Math.floor(num(s.seats, 1))),
    w: workflows.map((wf) => [
      String(wf.name == null ? '' : wf.name),
      num(wf.minutes, 0),
      num(wf.runsPerDay, 0),
      OS_CODES[wf.os] || 'l',
      Math.max(1, Math.floor(num(wf.parallelJobs, 1))),
    ]),
  };
  return b64urlEncode(JSON.stringify(payload));
}

/**
 * Decode a hash payload back into a state object, or null if it's malformed.
 * Accepts an optional leading '#'. Never throws.
 */
export function decodeState(hash) {
  if (typeof hash !== 'string' || hash.length === 0) return null;
  const raw = hash[0] === '#' ? hash.slice(1) : hash;
  if (!raw) return null;
  try {
    const obj = JSON.parse(b64urlDecode(raw));
    if (!obj || typeof obj !== 'object') return null;
    const wArr = Array.isArray(obj.w) ? obj.w : [];
    const workflows = wArr
      .filter((row) => Array.isArray(row))
      .map((row) => ({
        name: String(row[0] == null ? '' : row[0]),
        minutes: num(row[1], 0),
        runsPerDay: num(row[2], 0),
        os: OS_BY_CODE[row[3]] || 'linux',
        parallelJobs: Math.max(1, Math.floor(num(row[4], 1))),
      }));
    return {
      plan: PLAN_BY_CODE[obj.p] || 'free',
      isPrivate: obj.r !== 0,
      seats: Math.max(1, Math.floor(num(obj.s, 1))),
      workflows,
    };
  } catch {
    return null;
  }
}
