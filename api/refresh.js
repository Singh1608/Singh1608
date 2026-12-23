// Scheduled refresh: sweep the ATS boards, append anything new to the feed.
//
// Triggered by the cron entry in vercel.json. Append-only by design — a role
// that disappears from a job board stays in the feed, because the page's "All"
// tab is meant to be the complete history and because a stored role may carry
// a flag the user set.
//
// Every run writes a log of itself to Blob, readable at /api/status. That is
// not decoration: Vercel Cron discards this function's HTTP response, so
// without a stored log a run where every board timed out is indistinguishable
// from a healthy one. The previous incarnation of this pipeline failed silently
// for four days for exactly that reason.

import { MAX_AGE_DAYS, ageInDays, checkAllLive, fetchAll, jobId, keep, readFeed, tooOld, writeFeed, writeRunLog } from "./_lib.js";
import { WORKDAY_HOST } from "./_verify.js";
import { assess, explain } from "./_fit.js";
import { keyMatches } from "./overrides.js";
import { SEED } from "./_seed.js";

// The cron sends CRON_SECRET. He can also start a scrape on demand with the
// edit key the dashboard already asks for (api/overrides.js), the same way
// api/verify.js allows it, so "scrape now" never needs the cron secret to
// leave Vercel. A run only reads public job boards and appends to the feed.
function unauthorized(req) {
  const cron = process.env.CRON_SECRET;
  const edit = process.env.PIPELINE_EDIT_KEY;
  // With no secret configured the endpoint would be an open trigger for
  // anyone who guessed the path. Refuse rather than run unprotected.
  if (!cron && !edit) return "CRON_SECRET is not configured";
  const got = (req.headers?.authorization || "").replace(/^Bearer\s+/i, "");
  if (!got) return "bad or missing authorization";
  if ((cron && keyMatches(got, cron)) || (edit && keyMatches(got, edit))) return null;
  return "bad or missing authorization";
}

// Persist the outcome, then answer. A failure to store the log must not mask
// the run's real result, so it is reported rather than thrown.
async function finish(res, status, run) {
  try {
    await writeRunLog(run);
  } catch (err) {
    run.run_log_error = err.message;
  }
  return res.status(status).json(run);
}

export default async function handler(req, res) {
  const denied = unauthorized(req);
  if (denied) {
    // Not logged: an unauthorized caller must not be able to overwrite the
    // record of the last real run.
    return res.status(401).json({ error: denied });
  }

  const startedAt = new Date().toISOString();

  // Fall back to the seed only when no feed exists yet. Once written, Blob is
  // authoritative: re-seeding over a real feed would drop every role the
  // sweep had added and every flag attached to them.
  const stored = await readFeed();
  const existing = stored || { jobs: SEED };
  const byId = new Map(existing.jobs.map((j) => [j.id, j]));
  const before = byId.size;

  let results;
  try {
    results = await fetchAll();
  } catch (err) {
    return finish(res, 502, {
      ok: false,
      stage: "ats_sweep",
      error: err.message,
      started_at: startedAt,
      finished_at: new Date().toISOString(),
    });
  }

  const sources = [];
  const added = [];
  const rejected = [];
  const seenNow = new Set();
  const today = new Date().toISOString().slice(0, 10);

  // Entries stored before the gates existed carry a flat tier and boilerplate
  // rationale. Re-assess them so the feed reads as one shortlist rather than
  // two eras of it. `status` is his — a flag he set is never touched — and
  // nothing is deleted; a failure is recorded on the entry instead.
  // Re-assessed on EVERY run, not once. Grading only ungraded entries meant a
  // tightened rule never reached anything already stored: the run that added
  // the technical-role exclusions reported regraded 0 and changed nothing,
  // leaving "IAM Governance Business Analyst" on the shortlist it was written
  // to remove. Judgement is pure and needs no network, so re-running it is
  // cheap and makes rule changes take effect immediately.
  let regraded = 0;
  let gatedOut = 0;
  for (const job of byId.values()) {
    const verdict = assess(job);
    job.tier = verdict.fit.tier;
    job.fit_score = verdict.fit.score;
    job.why = explain(job, verdict.fit);
    job.link_kind = verdict.link.kind;
    if (verdict.usable) {
      // A role can become usable again — a rule relaxes, or a link is fixed.
      // Leaving a stale reason behind would keep it hidden forever.
      delete job.gated_out;
    } else {
      job.gated_out = verdict.problems.join("; ");
      gatedOut++;
    }
    regraded++;
  }

  for (const { platform, board, jobs } of results) {
    let matched = 0;
    for (const raw of jobs) {
      if (!raw.url || !raw.title) continue;
      if (!keep(raw)) continue;
      matched++;

      const id = jobId(raw.company, raw.url);
      seenNow.add(id);

      // Still listed today: refresh liveness without touching anything the
      // user owns. `status` holds his flag and must never be rewritten here.
      const already = byId.get(id);
      if (already) {
        already.last_seen = today;
        already.live = true;
        already.on_board_at = startedAt;
        delete already.off_board_at;
        // Backfill the employer's posting date. Without this, entries stored
        // before dates were captured fall back to found_at — when WE first saw
        // the role — and every one of them reads as posted "this week", which
        // makes the age grouping worse than useless: confidently wrong.
        if (!already.posted_at && raw.posted_at) already.posted_at = raw.posted_at;
        continue;
      }

      if (tooOld(ageInDays(raw.posted_at, null))) {
        rejected.push({ company: raw.company, title: raw.title, why: `posted more than ${MAX_AGE_DAYS} days ago` });
        continue;
      }

      // Both gates, before anything enters the feed: the link must reach the
      // employer's own application system, and the role must actually suit
      // him. A near-miss is not worth a place on a shortlist.
      const verdict = assess({ ...raw, company: raw.company });
      if (!verdict.usable) {
        rejected.push({
          company: raw.company,
          title: raw.title,
          why: verdict.problems.join("; "),
        });
        continue;
      }

      const job = {
        id,
        title: raw.title,
        company: raw.company,
        url: raw.url,
        tier: verdict.fit.tier,
        fit_score: verdict.fit.score,
        why: explain(raw, verdict.fit),
        link_kind: verdict.link.kind,
        status: "new",
        found_at: today,
        posted_at: raw.posted_at || null,
        last_seen: today,
        on_board_at: startedAt,
        live: true,
      };
      byId.set(id, job);
      added.push(job);
    }
    sources.push({
      platform,
      board,
      fetched: jobs.length,
      matched,
      // A board that returns nothing at all is either a wrong slug or a dead
      // endpoint. Either way it is doing no work and should be visible as
      // such, rather than averaging into a plausible-looking total.
      reachable: jobs.length > 0,
    });
  }

  // Anything not returned by a board this run is no longer listed. It stays in
  // the feed — the history is the point, and it may carry a flag — but it is
  // marked so a dead posting cannot pass for a live one. Only entries from
  // boards that actually answered are judged, or an unreachable board would
  // mark its whole roster dead.
  const answered = new Set(
    sources.filter((s) => s.reachable).map((s) => s.board)
  );
  let wentStale = 0;
  for (const job of byId.values()) {
    if (seenNow.has(job.id)) continue;
    if (!answered.has(job.company)) continue; // board silent; verdict unknown
    // Recorded on its own, and not as live = false: the link check below sees
    // a 200 from a page that has lost its job and used to set it live again.
    // The page treats the role as not confirmed until a check proves it open.
    if (!job.off_board_at) {
      job.off_board_at = startedAt;
      job.last_seen = job.last_seen ?? job.found_at ?? null;
      wentStale++;
    }
  }

  // Actually open every stored link and see what comes back. Board absence
  // (above) only covers employers we sweep; most of the feed came from
  // elsewhere, and a 404 is the only honest way to know those are gone.
  //
  // This is the one check that cannot be done from the development sandbox,
  // whose proxy refuses employer sites outright. It runs here because here the
  // network is real.
  // Workday pages answer 200 whether or not the job exists, so asking them says
  // nothing and only adds to the requests Workday is already refusing.
  const isWorkday = (url) => { try { return WORKDAY_HOST.test(new URL(url).hostname); } catch { return false; } };
  const urls = [...byId.values()].map((j) => j.url).filter((u) => !isWorkday(u));
  const checked = await checkAllLive(urls, { concurrency: 8, budgetMs: 20000 });
  let confirmedDead = 0;
  let confirmedLive = 0;
  let uncheckable = 0;
  for (const job of byId.values()) {
    const result = checked.get(job.url);
    if (!result) { uncheckable++; continue; } // ran out of time budget
    job.http_status = result.status;
    job.checked_at = today;
    if (result.redirected_to) job.redirected_to = result.redirected_to;
    if (result.live === true) {
      job.live = true;
      if (!job.off_board_at) job.last_seen = today;
      confirmedLive++;
    }
    else if (result.live === false) { job.live = false; confirmedDead++; }
    else uncheckable++; // network error: not evidence either way
  }

  const dead = sources.filter((s) => !s.reachable).map((s) => s.board);

  const feed = {
    updated_at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    count: byId.size,
    jobs: [...byId.values()],
  };

  try {
    await writeFeed(feed);
  } catch (err) {
    return finish(res, 500, {
      ok: false,
      stage: "feed_write",
      error: err.message,
      would_have_added: added.length,
      started_at: startedAt,
      finished_at: new Date().toISOString(),
      sources,
    });
  }

  return finish(res, 200, {
    ok: true,
    stage: "complete",
    started_at: startedAt,
    finished_at: new Date().toISOString(),
    updated_at: feed.updated_at,
    seeded_from_scratch: !stored,
    before,
    after: feed.count,
    added: added.map((j) => `t${j.tier} ${j.company} — ${j.title}`),
    // Roles the gates turned away, with the reason. Without this the run looks
    // like it found nothing, when in fact it found things and refused them.
    rejected_count: rejected.length,
    rejected: rejected.slice(0, 20),
    regraded,
    gated_out: gatedOut,
    went_stale: wentStale,
    link_check: {
      checked: confirmedLive + confirmedDead,
      live: confirmedLive,
      dead: confirmedDead,
      unknown: uncheckable,
    },
    live_count: [...byId.values()].filter((j) => j.live !== false).length,
    boards_total: sources.length,
    boards_reachable: sources.length - dead.length,
    boards_unreachable: dead,
    sources,
  });
}
