// The edit key. Comparing digests takes the same time whatever was sent, so a
// wrong key reveals nothing about the right one.

import { createHash, timingSafeEqual } from "node:crypto";

export function keyMatches(got, expected) {
  const d = (v) => createHash("sha256").update(String(v)).digest();
  return timingSafeEqual(d(got), d(expected));
}

// null when allowed, otherwise { status, error }.
export function denied(req) {
  const expected = process.env.PIPELINE_EDIT_KEY;
  if (!expected) return { status: 503, error: "PIPELINE_EDIT_KEY is not configured" };
  const got = (req.headers?.authorization || "").replace(/^Bearer\s+/i, "");
  return got && keyMatches(got, expected) ? null : { status: 401, error: "bad or missing edit key" };
}

export function bodyOf(req) {
  if (req.body && typeof req.body === "object") return req.body;
  try { return JSON.parse(req.body || "{}"); } catch { return null; }
}
