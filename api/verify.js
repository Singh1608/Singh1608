// Daily dead-role check: runs after the refresh and opens every role still in
// the running for the shortlist.
//
// Triggered by its own cron entry in vercel.json, an hour after the refresh.
// On the Hobby plan a daily cron fires somewhere inside its hour, so a
// fifteen-minute gap could run this before the refresh it is meant to follow.
//
// Results go to their own Blob object, never into the feed. The refresh
// rewrites the feed, and two writers on one object would lose each other's
// changes. api/jobs.js merges the two when it serves the page.
//
// A role found closed stays closed and is not re-checked. Closure is recorded
// only on definite evidence (see _verify.js), and re-checking a closed posting
// every day would spend the time budget on roles that cannot come back.

import { ageInDays, readBlob, readFeed, tooOld, writeBlob } from "./_lib.js";
import { WORKDAY_HOST, verifyAll } from "./_verify.js";
import { extractFeatures } from "./_headhunter.js";
import { keyMatches } from "./overrides.js";

export const VERIFY_PATH = "pipeline/verify.json";
const HISTORY = 14;

// The cron sends CRON_SECRET. He can also start a check on demand with the
// edit key the page already asks him for (see api/overrides.js), so a run
// "now" never needs the cron secret to leave Vercel. A check only reads
// public postings and rewrites its own results, so the edit key is enough.
function unauthorized(req) {
  const cron = process.env.CRON_SECRET;
  const edit = process.env.PIPELINE_EDIT_KEY;
  if (!cron && !edit) return "neither CRON_SECRET nor PIPELINE_EDIT_KEY is configured";
  const got = (req.headers?.authorization || "").replace(/^Bearer\s+/i, "");
  if (!got) return "bad or missing authorization";
  if ((cron && keyMatches(got, cron)) || (edit && keyMatches(got, edit))) return null;
  return "bad or missing authorization";
}

export function readVerify() {
  return readBlob(VERIFY_PATH);
}

// Roles that are, or could become, shortlisted: open, not gated out, and not
// already found closed. Capped roles are included on purpose. They move up
// when a better role at the same employer closes, so they need to be known
// good before that happens. Roles past the 60-day limit are on no list, so the
// time goes to the ones that are.
export function candidates(jobs, results) {
  return jobs.filter((j) => j.url && j.live !== false && !j.gated_out && results[j.id]?.state !== "closed" &&
    !tooOld(ageInDays(results[j.id]?.posted_at || j.posted_at, j.found_at)));
}

// When the stored check last proved the role open, or null. Checks written
// before confirmed_at existed called an empty page "open", so those count only
// when a platform's API answered or the page really showed a posting.
export function provenOpenAt(check, url) {
  if (!check) return null;
  if ("confirmed_at" in check) return check.confirmed_at;
  if (check.state !== "open") return null;
  if (check.method !== "page") return check.checked_at || null;
  let host = "";
  try { host = new URL(url).hostname; } catch { return null; }
  return check.features?.has_text && !WORKDAY_HOST.test(host) ? check.checked_at || null : null;
}

// Never-checked first, then the longest unchecked, then best fit. If the
// budget runs out, what was skipped goes first next time.
function priority(results) {
  return (a, b) => {
    const ca = results[a.id]?.checked_at || "";
    const cb = results[b.id]?.checked_at || "";
    if (ca !== cb) return ca < cb ? -1 : 1;
    return (b.fit_score ?? 0) - (a.fit_score ?? 0);
  };
}

export default async function handler(req, res) {
  const denied = unauthorized(req);
  if (denied) return res.status(401).json({ error: denied });

  const startedAt = new Date().toISOString();
  const today = startedAt.slice(0, 10);
  const [feed, stored] = await Promise.all([readFeed(), readVerify()]);
  if (!feed?.jobs) return res.status(503).json({ error: "no feed to verify yet" });

  const results = { ...(stored?.results || {}) };
  const todo = candidates(feed.jobs, results).sort(priority(results));
  const checked = await verifyAll(todo.map((j) => j.url), { concurrency: 8, budgetMs: 45000 });

  const newlyClosed = [];
  const tally = { open: 0, closed: 0, unknown: 0 };
  for (const job of todo) {
    const v = checked.get(job.url);
    if (!v) continue; // out of budget; first in line next run
    tally[v.state]++;
    const prev = results[job.id] || {};
    const entry = {
      state: v.state,
      method: v.method,
      reason: v.reason || null,
      checked_at: startedAt,
      // When a check last proved the role open. An unknown result keeps the
      // earlier date, and api/jobs.js stops trusting it after a few days.
      confirmed_at: v.state === "open" ? startedAt : provenOpenAt(prev, job.url),
      // Keep the last good posting date if this check did not find one.
      posted_at: v.posted_at || prev.posted_at || null,
      // What the Head Hunter score reads from the posting (api/_headhunter.js).
      // Only the findings are stored, not the text, so the feed stays small;
      // the weights apply on read. Kept from the last check that saw the text.
      features: v.text ? extractFeatures(v.text, v.meta || {}) : prev.features || null,
    };
    if (v.state === "closed") {
      entry.closed_at = startedAt;
      newlyClosed.push({ id: job.id, company: job.company, title: job.title, url: job.url, reason: v.reason });
    }
    results[job.id] = entry;
  }

  const run = {
    started_at: startedAt,
    finished_at: new Date().toISOString(),
    date: today,
    candidates: todo.length,
    checked: checked.size,
    not_reached: todo.length - checked.size,
    ...tally,
    newly_closed: newlyClosed,
  };
  const out = {
    results,
    last_run: run,
    history: [run, ...(stored?.history || [])].slice(0, HISTORY).map((r) => ({
      date: r.date, checked: r.checked, closed: r.closed, unknown: r.unknown,
      newly_closed: (r.newly_closed || []).length,
    })),
  };
  try {
    await writeBlob(VERIFY_PATH, out);
  } catch (err) {
    return res.status(502).json({ ...run, error: `could not store results: ${err.message}` });
  }
  return res.status(200).json(run);
}
