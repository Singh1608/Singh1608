// Reads and writes, in one place so the scraper, the CLI and the API agree.

import { migrate } from "./db.js";
import { CATEGORY_KEYS } from "./scoring/category.js";

const iso = (v) => (v instanceof Date ? v.toISOString() : v ?? null);
const day = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v ? String(v).slice(0, 10) : null);

const JOB_COLUMNS = [
  "id", "company", "title", "url", "board", "location", "link_kind", "gated_reason", "why", "first_seen", "posted_at",
  "state", "state_source", "state_reason", "checked_at", "confirmed_at", "closed_at", "misses",
  "text", "text_hash", "text_at", "features", "meta",
];

function jobRow(r) {
  const out = { ...r, first_seen: day(r.first_seen) };
  for (const k of ["posted_at", "checked_at", "confirmed_at", "closed_at", "text_at", "updated_at"]) if (k in r) out[k] = iso(r[k]);
  return out;
}

// `after` and `limit` read it in pages, for a caller that cannot take it whole.
export async function loadJobs(db, { withText = false, after = "", limit = null } = {}) {
  const cols = JOB_COLUMNS.filter((c) => withText || c !== "text").map((c) => (c === "first_seen" ? "first_seen::text as first_seen" : c));
  const { rows } = await db.query(`select ${cols.join(", ")} from jobs where id > $1 order by id limit $2`, [after, limit]);
  return rows.map(jobRow);
}

export async function hasJobs(db) {
  return (await db.query("select 1 from jobs limit 1")).rows.length > 0;
}

export async function loadJob(db, id) {
  const { rows } = await db.query("select *, first_seen::text as first_seen from jobs where id = $1", [id]);
  return rows[0] ? jobRow(rows[0]) : null;
}

export async function saveJobs(db, jobs, chunk = 50) {
  const cols = JOB_COLUMNS.join(", ");
  // first_seen is when it was first found, so a later write never moves it.
  const sets = JOB_COLUMNS.filter((c) => c !== "id" && c !== "first_seen").map((c) => `${c} = excluded.${c}`).join(", ");
  for (let i = 0; i < jobs.length; i += chunk) {
    const rows = jobs.slice(i, i + chunk).map((j) => {
      const row = Object.fromEntries(JOB_COLUMNS.map((c) => [c, j[c] ?? null]));
      return { ...row, state: row.state || "unconfirmed", misses: row.misses || 0, first_seen: row.first_seen || new Date().toISOString().slice(0, 10) };
    });
    await db.query(
      `insert into jobs (${cols}, updated_at) select ${cols}, now() from jsonb_populate_recordset(null::jobs, $1::jsonb)
       on conflict (id) do update set ${sets}, updated_at = now()`,
      [JSON.stringify(rows)],
    );
  }
}

// --- scores from reading the whole posting ----------------------------------

export const VERDICTS = ["APPLY + TAILOR", "APPLY", "STRETCH", "SKIP", "EXCLUDED", "CLOSED"];
const str = (v, max) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

// Keeps only known fields, bounded, or returns null for a malformed result.
export function cleanScore(r) {
  if (!r || typeof r !== "object") return null;
  if (!Number.isInteger(r.score) || r.score < 0 || r.score > 100 || !VERDICTS.includes(r.verdict)) return null;
  const parts = {};
  for (const [k, max] of [["skills", 40], ["seniority", 25], ["domain", 20], ["practical", 15]]) {
    const s = r.parts?.[k]?.score;
    if (Number.isInteger(s) && s >= 0 && s <= max) parts[k] = { score: s, max, note: str(r.parts[k].note, 400) || "" };
  }
  return {
    score: r.score, verdict: r.verdict, parts, gap: str(r.gap, 300), summary: str(r.summary, 600),
    company: str(r.company, 120), title: str(r.title, 200), url: str(r.url, 500), text_hash: str(r.text_hash, 32),
    note: str(r.note, 200), scored_at: r.scored_at || null,
  };
}

export async function latestScores(db) {
  const { rows } = await db.query("select distinct on (job_id) * from deep_scores order by job_id, scored_at desc, id desc");
  return new Map(rows.map((r) => [r.job_id, { ...r, scored_at: iso(r.scored_at) }]));
}

export async function addScores(db, results, note = null) {
  const rejected = [];
  let saved = 0;
  for (const [id, raw] of Object.entries(results || {}).slice(0, 500)) {
    const s = id.length <= 200 ? cleanScore(raw) : null;
    if (!s) { rejected.push(id); continue; }
    await db.query(
      `insert into deep_scores (job_id, score, verdict, parts, gap, summary, company, title, url, text_hash, note, scored_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, coalesce($12::timestamptz, now()))`,
      [id, s.score, s.verdict, JSON.stringify(s.parts), s.gap, s.summary, s.company, s.title, s.url, s.text_hash, s.note || str(note, 200), s.scored_at],
    );
    saved++;
  }
  const { rows } = await db.query("select count(distinct job_id)::int as n from deep_scores");
  return { saved, rejected, total: rows[0].n };
}

// Scores from the old build carry its text hash, marked "old:". Once the posting
// has been read here, the score takes the new hash and counts as up to date.
export async function adoptOldScores(db) {
  await db.query(`update deep_scores s set text_hash = j.text_hash from jobs j
    where j.id = s.job_id and s.text_hash like 'old:%' and j.text_hash is not null`);
}

// --- tracking ------------------------------------------------------------------

export const STATUSES = ["new", "flagged", "applied", "dismissed"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Returns the change with only valid fields, or a string saying what is wrong.
export function cleanChange(c) {
  if (!c || typeof c.id !== "string" || !c.id || c.id.length > 200) return "id must be a non-empty string";
  const out = {};
  if (c.status !== undefined) {
    if (!STATUSES.includes(c.status)) return `status must be one of ${STATUSES.join(", ")}`;
    out.status = c.status;
  }
  if (c.note !== undefined) {
    if (c.note !== null && (typeof c.note !== "string" || c.note.length > 4000)) return "note must be text of at most 4000 characters";
    out.note = c.note || null;
  }
  if (c.applied_on !== undefined) {
    if (c.applied_on !== null && !(DATE.test(c.applied_on) && !Number.isNaN(Date.parse(c.applied_on)))) return "applied_on must be a date like 2026-12-23";
    out.applied_on = c.applied_on;
  }
  if (c.category !== undefined) {
    if (c.category !== null && !CATEGORY_KEYS.has(c.category)) return "unknown category";
    out.category = c.category;
  }
  return Object.keys(out).length ? out : "nothing to change";
}

export async function loadTracking(db) {
  const { rows } = await db.query("select job_id, status, note, applied_on::text as applied_on, category, updated_at from tracking");
  return rows.map((r) => ({ ...r, updated_at: iso(r.updated_at) }));
}

// Only the ids: the notes themselves are nobody else's business.
export async function trackedIds(db) {
  return (await db.query("select job_id from tracking")).rows.map((r) => r.job_id);
}

// Changes only the fields that were sent, so two devices editing different
// fields of one role do not undo each other. Marking a role applied dates it.
export async function track(db, id, change, { at = null } = {}) {
  const has = (k) => Object.hasOwn(change, k);
  const { rows } = await db.query(
    `insert into tracking (job_id, status, note, applied_on, category, updated_at)
     values ($1, coalesce($2, 'new'), $3, case when $7 then $4::date when $2 = 'applied' then current_date end, $5, coalesce($9::timestamptz, now()))
     on conflict (job_id) do update set
       status = coalesce($2, tracking.status),
       note = case when $6 then $3 else tracking.note end,
       applied_on = case
         when $7 then $4::date
         when $2 = 'applied' then coalesce(tracking.applied_on, current_date)
         when $2 is not null then null
         else tracking.applied_on end,
       category = case when $8 then $5 else tracking.category end,
       updated_at = coalesce($9::timestamptz, now())
     returning job_id, status, note, applied_on::text as applied_on, category, updated_at`,
    [id, change.status ?? null, change.note ?? null, change.applied_on ?? null, change.category ?? null,
      has("note"), has("applied_on"), has("category"), at],
  );
  return { ...rows[0], updated_at: iso(rows[0].updated_at) };
}

// --- runs ------------------------------------------------------------------------

export async function startRun(db, kind) {
  const { rows } = await db.query("insert into runs (kind) values ($1) returning id", [kind]);
  return rows[0].id;
}
export async function finishRun(db, id, ok, summary) {
  await db.query("update runs set finished_at = now(), ok = $2, summary = $3 where id = $1", [id, ok, JSON.stringify(summary)]);
}
export async function lastRun(db, kind) {
  const { rows } = await db.query("select * from runs where kind = $1 and finished_at is not null order by id desc limit 1", [kind]);
  const r = rows[0];
  return r ? { ...r, started_at: iso(r.started_at), finished_at: iso(r.finished_at) } : null;
}

export async function saveBoardResults(db, runId, results) {
  const rows = results.map((r) => ({ run_id: runId, board: r.key, platform: r.platform, outcome: r.outcome, http_status: r.http_status ?? null, detail: r.detail ?? null, fetched: r.fetched, kept: r.kept, complete: r.complete, ms: r.ms }));
  await db.query(
    `insert into board_results (run_id, board, platform, outcome, http_status, detail, fetched, kept, complete, ms)
     select run_id, board, platform, outcome, http_status, detail, fetched, kept, complete, ms
     from jsonb_populate_recordset(null::board_results, $1::jsonb)`,
    [JSON.stringify(rows)],
  );
}

// The latest result for every board, and when each last answered.
export async function boardHealth(db) {
  const { rows } = await db.query(`
    select distinct on (b.board) b.*, r.started_at,
      (select max(r2.started_at) from board_results b2 join runs r2 on r2.id = b2.run_id
        where b2.board = b.board and b2.outcome = 'ok') as last_ok
    from board_results b join runs r on r.id = b.run_id
    order by b.board, b.run_id desc`);
  return rows.map((r) => ({ ...r, started_at: iso(r.started_at), last_ok: iso(r.last_ok) }));
}

// --- what a scrape needs ----------------------------------------------------------

// The whole list a scrape may do, whether it talks to the database itself or
// through the site (src/ingest.js). Reading notes or deleting is not on it.
const SCRAPE = { migrate, hasJobs, loadJobs, saveJobs, latestScores, addScores, adoptOldScores, trackedIds, track, startRun, finishRun, saveBoardResults };
export const OPERATIONS = Object.keys(SCRAPE);
export const localStore = (db) => Object.fromEntries(Object.entries(SCRAPE).map(([name, fn]) => [name, (...args) => fn(db, ...args)]));
