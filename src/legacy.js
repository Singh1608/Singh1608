// The old build's data, read through its public API and turned into the new
// shape. Used twice: `pipeline import` moves it into the database, and preview
// deployments show it before the database exists.

import { BOARDS, boardKey } from "./boards.js";

// The old build's last deployment. The main address now serves this one.
export const LEGACY_URL = "https://poland-job-scraper-2btm6jrb6-chandrashekhar16.vercel.app";
const BOARD_BY_NAME = new Map(BOARDS.map((b) => [b.name, boardKey(b)]));

export function convertLegacy(feed, overrides = {}) {
  const jobs = [], scores = {}, tracking = [];
  for (const j of feed.jobs || []) {
    const closed = !!j.closed;
    jobs.push({
      id: j.id, company: j.company, title: j.title, url: j.url, board: BOARD_BY_NAME.get(j.company) || null,
      location: null, link_kind: j.link_kind || null, gated_reason: j.gated_out || null, why: j.why || null,
      first_seen: j.found_at || null, posted_at: j.posted_at || null,
      // The old "live" flag was set by any page that answered 200, so nothing it
      // called open is taken as confirmed. Closures did need evidence.
      state: closed ? "closed" : "unconfirmed",
      state_source: "old pipeline", state_reason: closed ? j.closed.reason : "carried over from the old pipeline, not checked yet",
      checked_at: j.verified_at || null, confirmed_at: null, closed_at: closed ? j.closed.since || j.last_seen || null : null, misses: 0,
      text: null, text_hash: null, text_at: null,
      features: j.excluded ? { languages_required: String(j.excluded).replace(/^posting requires /, "").split(" and ") } : null, meta: null,
      // Shown on previews only; the database works these out itself from the text.
      estimate: j.score_parts ? { total: j.score, band: j.band, basis: j.score_basis, parts: j.score_parts, excluded: j.excluded || null } : null,
      estimate_ats: j.ats || null,
    });
    // The two builds hash text differently. Marked "old:", so the first scrape
    // that reads the posting adopts the score instead of asking for a new one.
    if (j.deep) scores[j.id] = { ...j.deep, company: j.company, title: j.title, url: j.url, text_hash: j.deep.text_hash ? `old:${j.deep.text_hash}`.slice(0, 32) : null };
  }
  for (const [id, category] of Object.entries(overrides.categories || {})) tracking.push({ id, category });
  return { jobs, scores, tracking };
}

export async function fetchLegacy(base = LEGACY_URL, fetchFn = fetch) {
  const get = async (path) => {
    const res = await fetchFn(`${base}${path}`, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`${path} returned HTTP ${res.status}`);
    return res.json();
  };
  const [feed, overrides] = await Promise.all([get("/api/jobs"), get("/api/overrides").catch(() => ({}))]);
  if (!Array.isArray(feed.jobs) || !("actionable" in (feed.jobs[0] || {}))) throw new Error("that address is not serving the old pipeline's feed");
  return convertLegacy(feed, overrides);
}
