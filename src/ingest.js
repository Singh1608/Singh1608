// How the nightly scrape on GitHub saves without holding the database password.
//
// GitHub gives each job a short-lived token, signed by GitHub, that says which
// repository, branch and workflow it is. This site checks the signature and
// those facts, so there is no secret to copy, leak or rotate. A caller can only
// name an operation from the store's list. It never sends SQL.

import { createPublicKey, verify } from "node:crypto";
import { localStore, OPERATIONS } from "./store.js";

const ISSUER = "https://token.actions.githubusercontent.com";
export const AUDIENCE = "poland-role-pipeline";
const REPOSITORY_ID = "353041203"; // Singh1608/Singh1608: the number survives a rename, and nobody else can take it
const BRANCHES = ["refs/heads/claude/job-scraper-polish-companies-3n0xb0", "refs/heads/main"];
const WORKFLOW = "/.github/workflows/pipeline.yml@";
const EVENTS = ["schedule", "workflow_dispatch"];
const SKEW = 60;

const decode = (part) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));

let cached = { at: 0, keys: [] };
async function keyFor(kid, fetchFn) {
  const find = () => cached.keys.find((k) => k.kid === kid && k.kty === "RSA");
  // An unknown key id asks GitHub again, but at most once a minute.
  if (Date.now() - cached.at > 3_600_000 || (!find() && Date.now() - cached.at > 60_000)) {
    const res = await fetchFn(`${ISSUER}/.well-known/jwks`, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`GitHub's signing keys returned HTTP ${res.status}`);
    cached = { at: Date.now(), keys: (await res.json()).keys || [] };
  }
  return find();
}
export const forgetKeys = () => { cached = { at: 0, keys: [] }; };

// Null when the token is this repository's own scrape job, otherwise why not.
export async function refusal(token, { fetch: fetchFn = fetch, now = Date.now() } = {}) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return "no token";
  let head, claims;
  try { head = decode(parts[0]); claims = decode(parts[1]); } catch { return "unreadable token"; }
  if (head?.alg !== "RS256" || !claims) return "unexpected token type";
  const jwk = await keyFor(head.kid, fetchFn);
  if (!jwk) return "unknown signing key";
  const signed = verify("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(parts[2], "base64url"));
  if (!signed) return "bad signature";

  const seconds = now / 1000;
  if (claims.iss !== ISSUER) return "wrong issuer";
  if (claims.aud !== AUDIENCE) return "wrong audience";
  if (!(claims.exp > seconds - SKEW) || claims.nbf > seconds + SKEW) return "expired";
  if (String(claims.repository_id) !== REPOSITORY_ID) return "another repository";
  if (!BRANCHES.includes(claims.ref)) return "another branch";
  if (!String(claims.workflow_ref || "").endsWith(`${WORKFLOW}${claims.ref}`)) return "another workflow";
  if (!EVENTS.includes(claims.event_name)) return "another kind of run";
  return null;
}

export async function perform(db, body) {
  const { op, args = [] } = body || {};
  if (typeof op !== "string" || !OPERATIONS.includes(op) || !Array.isArray(args) || args.length > 4) return null;
  const result = await localStore(db)[op](...args);
  return { result: result instanceof Map ? [...result] : result ?? null };
}
