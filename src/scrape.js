// One nightly run: read the boards, update what is known, check the rest.
//
//   1. Read tonight's boards. A role on a board is confirmed open.
//   2. For roles that were not on a board tonight, ask the platform about the
//      posting itself.
//   3. Decide open, closed or unconfirmed from that evidence (decideState).
//   4. Save, with a row per board saying what happened.
//
// This replaces two Vercel functions that ran an hour apart inside a 60-second
// limit and disagreed: the first marked a role gone when its board dropped it,
// then marked it live again because the dead page still answered 200.

import { createHash } from "node:crypto";
import { READERS } from "./platforms/readers.js";
import { checkPosting } from "./platforms/posting.js";
import { BOARDS, boardKey } from "./boards.js";
import { companyKey, JOB_BOARD_READERS, jobBoardOf } from "./jobboards.js";
import { jobId, keep, matchesLocation } from "./filters.js";
import { assess, explain } from "./scoring/fit.js";
import { extractFeatures } from "./scoring/headhunter.js";
import { similarity } from "./text.js";
import { localStore } from "./store.js";

export const hashText = (t) => createHash("sha1").update(String(t || "").replace(/\s+/g, " ").trim()).digest("hex").slice(0, 16);
// "(f/m/x)" goes; "(Banking)" stays, because "(Wealth Management)" is another job.
export const normTitle = (t) => String(t || "").toLowerCase().replace(/\(\s*[a-zäöüł](?:\s*[/|,]\s*[a-zäöüł*]+)+\s*\)/g, " ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const DAY = 86_400_000;
const FULL_TEXT = 400;       // shorter than this is a teaser, not the posting
const SAME_TEXT = 0.9;       // word overlap at which two readings are one posting
const OPEN_FOR_DAYS = 2;     // how long evidence of being open lasts
const MISSES_TO_CLOSE = 2;   // complete board reads without it
const REREAD_DAYS = 14;

const ALL_READERS = { ...READERS, ...JOB_BOARD_READERS };

// `known` and `maxNew` matter to job boards only: links already stored are not
// opened again, and no more than maxNew new ones are opened per board per night.
export async function readBoards(boards, http, { log = () => {}, now = Date.now, known, maxNew, since } = {}) {
  return Promise.all(boards.map(async (b) => {
    const t0 = now();
    const base = { board: b, key: boardKey(b), platform: b.platform };
    try {
      const { jobs, complete, urls, waiting } = await ALL_READERS[b.platform](b, http, { known, maxNew, since });
      const kept = jobs.filter((j) => j.url && j.title && keep(j));
      const others = jobs.filter((j) => !kept.includes(j) && matchesLocation(j.location)).slice(0, 3).map((j) => j.title);
      log(`ok       ${base.key}: ${urls ? `${urls.length} listed, ` : ""}${jobs.length} read, ${kept.length} kept${complete ? "" : " (partial list)"}${waiting ? `, ${waiting} left for tomorrow` : ""}`);
      return { ...base, outcome: "ok", complete, jobs: kept, others, urls: urls || jobs.map((j) => j.url), fetched: urls ? urls.length : jobs.length, kept: kept.length, ms: now() - t0 };
    } catch (err) {
      const outcome = err.kind || "error";
      log(`${outcome.padEnd(8)} ${base.key}: ${err.message}`);
      return { ...base, outcome, http_status: err.status ?? null, detail: String(err.message).slice(0, 300), complete: false, jobs: [], urls: [], fetched: 0, kept: 0, ms: now() - t0 };
    }
  }));
}

// The one place that decides whether a role is open.
//   listed   it was on its employer's board tonight
//   misses   complete board reads in a row without it
//   check    what the posting itself said, or null if it was not asked
export function decideState(job, { listed, misses, check, at }) {
  const board = jobBoardOf(job.url) || "employer's board", theBoard = jobBoardOf(job.url) || "the employer's board";
  const seen = (source, extra = {}) => ({ state: "open", state_source: source, state_reason: null, confirmed_at: at, closed_at: null, ...extra });
  const gone = (source, reason) => ({ state: "closed", state_source: source, state_reason: reason, closed_at: job.state === "closed" && job.closed_at ? job.closed_at : at });

  if (check?.state === "closed") return gone(check.source, check.reason);
  if (listed) return seen(board);
  // A careers page that still answers is weaker evidence than a complete board
  // that no longer has the role.
  if (check?.state === "open" && !(check.source === "careers page" && misses >= MISSES_TO_CLOSE)) return seen(check.source);
  if (misses >= MISSES_TO_CLOSE) return gone(board, `not on ${theBoard} the last ${misses} times it was read`);

  const reason = misses ? `missing from ${theBoard} on the last read` : check?.reason || "not checked tonight";
  const recent = job.confirmed_at && Date.parse(at) - Date.parse(job.confirmed_at) < OPEN_FOR_DAYS * DAY;
  if (recent && !misses) return { state: "open", state_source: job.state_source, state_reason: null };
  return { state: "unconfirmed", state_source: check?.source || job.state_source || null, state_reason: reason };
}

function setText(job, text, meta, at) {
  if (!text || text.length < FULL_TEXT) return;
  if (meta) job.meta = { ...job.meta, ...Object.fromEntries(Object.entries(meta).filter(([, v]) => v)) };
  job.text_at = at;
  // Same posting with different page furniture: keep the first reading, so its
  // hash stays put and the role is not sent back for scoring.
  if (job.text && similarity(job.text, text) >= SAME_TEXT) return;
  job.text = text;
  job.text_hash = hashText(text);
}

function regate(job) {
  const v = assess(job);
  job.link_kind = v.link.kind;
  job.why = explain(job, v.fit);
  job.gated_reason = v.usable ? null : v.problems.join("; ");
  return v.usable;
}

// The same role on a job board and on the employer's own site, or on two job
// boards. The employer's own listing wins, then the one found first. The others
// stay stored, so their pages are not opened again every night, but are not shown.
export function hideDuplicates(jobs) {
  const own = (j) => (jobBoardOf(j.url) ? 1 : 0);
  const applyKey = (u) => { try { const x = new URL(u);
    // On these sites the address is one page and the job is in the query.
    const inQuery = /\.aspx$/i.test(x.pathname) ? [...x.searchParams].filter(([k]) => /^(?:oid|webid)$/i.test(k)).map(([, v]) => v).join() : "";
    return `${x.hostname}${x.pathname}`.toLowerCase().replace(/\/(?:apply)?\/?$/, "") + inQuery; } catch { return null; } };
  const first = new Map();
  let hidden = 0;
  for (const j of [...jobs].filter((x) => x.state !== "closed" && !x.gated_reason).sort((a, b) => own(a) - own(b) || String(a.first_seen).localeCompare(String(b.first_seen)) || a.id.localeCompare(b.id))) {
    const keys = [`${companyKey(j.company)}|${normTitle(j.title)}`, applyKey(j.meta?.apply_url || (own(j) ? null : j.url))].filter(Boolean);
    const twin = keys.map((k) => first.get(k)).find(Boolean);
    // Two roles with one title on the employer's own site may be two vacancies.
    if (twin && own(j)) { j.gated_reason = `also listed by ${jobBoardOf(twin.url) || `${twin.company} directly`}`; hidden++; continue; }
    for (const k of keys) if (!first.has(k)) first.set(k, j);
  }
  return hidden;
}

// Roles to ask about individually, most useful first.
export function toCheck(jobs, { listedIds, at, only = null }) {
  const age = (iso) => (iso ? Date.parse(at) - Date.parse(iso) : Infinity);
  return jobs
    .filter((j) => {
      if (only && !only.has(j.board)) return false;
      if (j.state === "closed" || (j.gated_reason && !assess(j).unread)) return false;
      const needsText = !j.text || age(j.text_at) > REREAD_DAYS * DAY;
      // Greenhouse says what its application form asks only posting by posting.
      const needsForm = /greenhouse\.io\//.test(j.url) && !j.meta?.form;
      if (listedIds.has(j.id)) return needsText || needsForm;
      if (j.features?.languages_required?.length && !j.misses) return false;
      return true;
    })
    .sort((a, b) => (b.misses > 0) - (a.misses > 0) || !b.text - !a.text || age(b.checked_at) - age(a.checked_at));
}

export async function scrape({ db, store = localStore(db), http, boards, maxChecks = 400, maxNew, kind = "scrape", log = () => {}, now = () => new Date() }) {
  const runId = await store.startRun(kind);
  const at = now().toISOString();
  const today = at.slice(0, 10);
  // A run over a few boards says nothing about roles from the others.
  const only = kind === "scrape-part" ? new Set(boards.map(boardKey)) : null;
  try {
    const jobs = new Map((await store.loadJobs({ withText: true })).map((j) => [j.id, j]));
    const scores = await store.latestScores();
    // Some stored roles have an id that was not made from their link. Matching
    // on the link as well keeps their score and history.
    const idByUrl = new Map([...jobs.values()].map((j) => [j.url, j.id]));

    log(`Reading ${boards.length} of ${BOARDS.length} boards`);
    const results = await readBoards(boards, http, { log, known: new Set(idByUrl.keys()), maxNew });

    const listedIds = new Set();
    const added = [], rejected = [];
    for (const r of results) {
      // A known role counts as listed even if today's filters would not pick it.
      for (const url of r.urls) if (idByUrl.has(url)) listedIds.add(idByUrl.get(url));
      for (const raw of r.jobs) {
        const id = idByUrl.get(raw.url) || jobId(raw.company, raw.url);
        let job = jobs.get(id);
        if (!job) {
          const v = assess(raw);
          // From a job board it is stored anyway, hidden, so it is not opened again.
          // A plain title whose posting came without text is read before judging.
          if (!v.usable && !v.unread && !jobBoardOf(raw.url)) { rejected.push(`${raw.company}: ${raw.title} (${v.problems.join("; ")})`); continue; }
          job = { id, company: raw.company, first_seen: today, state: "unconfirmed", misses: 0 };
          jobs.set(id, job);
          added.push(job);
        }
        Object.assign(job, { title: raw.title.trim(), url: raw.url, board: r.key, location: raw.location || job.location || null, posted_at: job.posted_at || raw.posted_at });
        setText(job, raw.description, raw.meta || null, at);
        listedIds.add(id);
      }
    }

    // Count a miss only where the whole board was read.
    const readInFull = new Set(results.filter((r) => r.outcome === "ok" && r.complete).map((r) => r.key));
    for (const job of jobs.values()) {
      if (listedIds.has(job.id)) job.misses = 0;
      else if (job.state !== "closed" && readInFull.has(job.board)) job.misses = (job.misses || 0) + 1;
      regate(job);
    }
    let duplicates = hideDuplicates([...jobs.values()]);

    const queue = toCheck([...jobs.values()], { listedIds, at, only }).slice(0, maxChecks);
    log(`Checking ${queue.length} postings one by one`);
    const checks = new Map(await Promise.all(queue.map(async (j) => [j.id, await checkPosting(j.url, http)])));

    const newlyClosed = [], reopened = [];
    const checkTally = { open: 0, closed: 0, unconfirmed: 0 };
    for (const job of jobs.values()) {
      const listed = listedIds.has(job.id);
      let check = checks.get(job.id) || null;
      // The board listed it minutes ago. One failed lookup on the same platform
      // does not outweigh that; a careers page saying "filled" does.
      if (listed && check?.state === "closed" && check.source !== "careers page") check = null;
      if (check) {
        checkTally[check.state]++;
        job.checked_at = at;
        // The posting's own date beats Workday's "30+ days ago".
        if (check.posted_at) job.posted_at = check.posted_at;
        if (check.state === "open") {
          const waiting = !!job.gated_reason && !job.text;
          setText(job, check.text, check.meta, at);
          if (waiting && job.text) regate(job);
        }
      }
      const was = job.state;
      if ((was !== "closed" || listed) && (listed || !only || only.has(job.board))) Object.assign(job, decideState(job, { listed, misses: job.misses, check, at }));
      if (job.state === "closed" && was !== "closed") newlyClosed.push({ id: job.id, company: job.company, title: job.title, reason: job.state_reason, url: job.url });
      if (was === "closed" && job.state === "open") reopened.push(`${job.company}: ${job.title}`);
      // Re-read every night, so a rule change reaches every stored role.
      job.features = job.text ? extractFeatures(job.text, job.meta || {}) : null;
    }

    // Postings read just now may be copies of roles already here, or the original.
    duplicates += hideDuplicates([...jobs.values()]);

    const reposts = carryScores([...jobs.values()], scores);
    await store.saveJobs([...jobs.values()]);
    await store.adoptOldScores();
    if (Object.keys(reposts).length) await store.addScores(reposts, "same posting, listed again under a new link");
    await store.saveBoardResults(runId, results);

    const failed = results.filter((r) => r.outcome !== "ok");
    const states = { open: 0, closed: 0, unconfirmed: 0 };
    for (const j of jobs.values()) states[j.state]++;
    const summary = {
      boards_total: BOARDS.length,
      boards_read: results.length,
      boards_ok: results.length - failed.length,
      boards_failed: failed.map((r) => ({ board: r.key, outcome: r.outcome, http_status: r.http_status, detail: r.detail })),
      sites_refusing: http.refusingHosts?.() || [],
      requests: http.stats?.requests ?? null,
      jobs_total: jobs.size, states,
      duplicates,
      added: added.filter((j) => !j.gated_reason).map((j) => `${j.company}: ${j.title}`),
      rejected_count: rejected.length, rejected: rejected.slice(0, 40),
      checked: checks.size, check_results: checkTally,
      newly_closed: newlyClosed, reopened, reposts: Object.keys(reposts).length,
    };
    // A night when most boards could not be read is a failed night, and says so.
    const ok = summary.boards_ok >= results.length / 2;
    await store.finishRun(runId, ok, summary);
    return { ok, runId, ...summary };
  } catch (err) {
    await store.finishRun(runId, false, { error: err.message }).catch(() => {});
    throw err;
  }
}

// When an employer lists the same posting again under a new link, its score
// comes with it. Flix re-listed four roles in two weeks, each read from scratch.
export function carryScores(jobs, scores) {
  const scored = new Map();
  for (const j of jobs) {
    const s = scores.get(j.id);
    if (!s || !j.text) continue;
    const k = `${j.company}|${normTitle(j.title)}`;
    scored.set(k, [...(scored.get(k) || []), { j, s }]);
  }
  const out = {};
  for (const j of jobs) {
    if (scores.has(j.id) || !j.text || j.state === "closed") continue;
    const twin = (scored.get(`${j.company}|${normTitle(j.title)}`) || []).find((c) => similarity(c.j.text, j.text) >= SAME_TEXT);
    if (twin) out[j.id] = { ...twin.s, title: j.title, url: j.url, text_hash: j.text_hash, scored_at: null, note: null };
  }
  return out;
}
