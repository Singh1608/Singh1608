// What the morning head-hunt reads: the shortlist with each posting's text.
//
// The text was stored by the nightly scrape, so this no longer fetches forty
// postings live, and an employer refusing a request at 7:00 cannot hide a role.

import { createHash } from "node:crypto";
import { loadView, MIN_AUTO } from "./view.js";

const extraId = (url) => `url-${createHash("sha1").update(url).digest("hex").slice(0, 10)}`;
const MAX_TEXT = 9000, MAX_BRIEF = 4000;

// The lines a screener reads. The rest is employer boilerplate.
const BRIEF_LINE = /\b(requir\w*|experience|years?|skills?|knowledge|proficien\w*|familiar\w*|degree|must|should|you will|you'll|responsib\w*|languages?|polish|german|french|english|fluent|salary|pln|eur|remote|hybrid|office|on-?site|location|warsaw|krak[oó]w|nice to have|preferred|qualif\w*|background|expertise|ability|certif\w*|we offer|contract|b2b)\b/i;
export function brief(text) {
  const lines = String(text || "").split(/\n+|(?<=[.;•])\s+(?=[A-Z•-])/).map((l) => l.trim()).filter((l) => l.length > 3);
  const seen = new Set(), keep = [];
  for (const l of lines.slice(3)) {
    const k = l.toLowerCase();
    if (!BRIEF_LINE.test(l) || seen.has(k)) continue;
    seen.add(k);
    keep.push(l.slice(0, 400));
  }
  return `${lines.slice(0, 3).join(" ").slice(0, 300)}\n- ${keep.join("\n- ")}`.slice(0, MAX_BRIEF);
}

export async function shortlist(db, { min = MIN_AUTO, ids = [], urls = [], short = false } = {}) {
  const view = await loadView(db, { withText: true });
  const wanted = new Set([...ids, ...urls.map(extraId)]);
  const known = new Set(view.map((r) => r.url));
  const picked = view.filter((r) => r.group !== "old").filter((r) =>
    wanted.has(r.id) || urls.includes(r.url) ||
    (!r.held_back && ["apply", "unread", "stretch"].includes(r.group) && (r.deep || r.auto.total >= min)));
  return {
    generated_at: new Date().toISOString(),
    min,
    unknown_urls: urls.filter((u) => !known.has(u)),
    roles: picked.map((r) => {
      const text = (r.job.text || "").slice(0, MAX_TEXT);
      return {
        id: r.id, company: r.company, title: r.title, url: r.url, location: r.job.location || r.place,
        score: r.auto.total, score_parts: r.auto.parts, posted_at: r.posted_at, found_at: r.first_seen,
        // The routine written for the old build knows "unknown", not "unconfirmed".
        state: r.state === "unconfirmed" ? "unknown" : r.state, state_reason: r.state_reason,
        text: short ? brief(text) : text, text_hash: r.job.text_hash,
        deep: r.deep, needs_scoring: !!text && (!r.deep || r.stale_score || !r.deep.text_hash),
      };
    }),
  };
}
