#!/usr/bin/env node
// pipeline: the command line for the Poland role pipeline.
//
// Exit codes: 0 done, 1 failed, 2 wrong usage. Results go to stdout and
// progress to stderr, so output can be piped.

import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { BOARDS, boardKey, boardsFor } from "../src/boards.js";
import { createHttp } from "../src/http.js";
import { migrate, openDb } from "../src/db.js";

const HELP = `pipeline <command> [options]

Scraping
  scrape              read tonight's boards, check open roles, save to the database
      --all             every board, not just tonight's
      --platform <p>    one platform only, e.g. workday
      --board <name>    boards whose name contains this
      --max-checks <n>  most postings to check one by one (default 400)
      --first-import    if the database is empty, copy the old pipeline's data first
  probe               read boards and report what each answers; saves nothing
      --candidates      the employers in src/candidates.js that are not in use yet
      --all, --platform, --board  as above
  discover            read boards, score what they list and print it; needs no database
      --days <n>        only roles posted in the last n days
      --skip <file>     leave out roles whose id or url is in this JSON file
      --min, --brief, --all, --platform, --board  as elsewhere (never reads Workday)
  boards              list the boards and how often each is read

Data
  import              copy the old pipeline's roles, scores and types into the database
      --from <url>      where the old pipeline is (default: the live site)
  export              write out the roles
      --format <f>      json (default) or csv
      --group <g>       apply, unread, stretch, low, excluded, old or closed
  headhunt pull       the shortlist with posting text, for scoring
      --min <n>         lowest automatic estimate to include (default 55)
      --new             only roles that need scoring
      --brief           requirement lines only
  headhunt push <file>  save scores from a JSON file ("-" reads stdin)
  track <role id>     record what you did about a role
      --status <s>      new, flagged, applied or dismissed
      --note <text>     --applied-on <yyyy-mm-dd>

Other
  status              is it working, and which boards are failing and why
  migrate             create or update the database tables

  --out <file>        write the result to a file instead of the screen
  --json              machine-readable output
  --github            in GitHub Actions: write the run summary and annotations

Every command except probe, discover and boards needs DATABASE_URL. On GitHub,
scrape and import save through the site at PIPELINE_URL instead.`;

const OPTIONS = {
  all: { type: "boolean" }, platform: { type: "string" }, board: { type: "string" }, "max-checks": { type: "string" },
  "first-import": { type: "boolean" }, candidates: { type: "boolean" }, from: { type: "string" }, format: { type: "string" }, group: { type: "string" },
  days: { type: "string" }, skip: { type: "string" },
  min: { type: "string" }, new: { type: "boolean" }, brief: { type: "boolean" },
  status: { type: "string" }, note: { type: "string" }, "applied-on": { type: "string" },
  out: { type: "string" }, json: { type: "boolean" }, github: { type: "boolean" }, help: { type: "boolean", short: "h" },
};

class Usage extends Error {}
const log = (m) => console.error(m);
const number = (v, name) => {
  if (v === undefined) return undefined;
  if (!Number.isInteger(Number(v)) || Number(v) < 0) throw new Usage(`--${name} needs a whole number`);
  return Number(v);
};

async function withDb(fn) {
  if (!process.env.DATABASE_URL) throw new Usage("DATABASE_URL is not set, and this command needs the database");
  const db = await openDb();
  try { return await fn(db); } finally { await db.close(); }
}

// A scrape on GitHub saves through the site and holds no database password.
async function withStore(fn) {
  const { PIPELINE_URL: url, ACTIONS_ID_TOKEN_REQUEST_URL: tokenUrl, ACTIONS_ID_TOKEN_REQUEST_TOKEN: tokenKey } = process.env;
  if (!process.env.DATABASE_URL && url && tokenUrl) {
    const { remoteStore } = await import("../src/remote.js");
    return fn(remoteStore({ url, tokenUrl, tokenKey }));
  }
  const { localStore } = await import("../src/store.js");
  return withDb((db) => fn(localStore(db)));
}

function pickBoards(o) {
  const platforms = o.platform ? o.platform.split(",").map((p) => p.trim()).filter(Boolean) : [null];
  for (const p of platforms) if (p && !BOARDS.some((b) => b.platform === p)) throw new Usage(`no boards on platform "${p}"`);
  const boards = platforms.flatMap((platform) => boardsFor(new Date(), { all: o.all, platform, name: o.board }));
  if (!boards.length) throw new Usage("no board matches that");
  return boards;
}

function emit(o, data, text) {
  const body = o.json || text === undefined ? JSON.stringify(data, null, 2) : text;
  if (o.out) { writeFileSync(o.out, `${body}\n`); log(`Wrote ${o.out}`); } else console.log(body);
}

const pad = (s, n) => String(s ?? "").padEnd(n);
const escapeCsv = (v) => {
  const s = String(v ?? "");
  // A leading = + - @ would run as a formula when the file is opened in Excel.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

// Annotations are readable from the commit page without opening the log.
function annotate(level, title, lines) {
  const enc = (s) => s.replace(/%/g, "%25").replace(/\r/g, "").replace(/\n/g, "%0A");
  console.error(`::${level} title=${enc(title).replace(/[:,]/g, " ")}::${enc(lines.join("\n"))}`);
}
function githubSummary(markdown) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
}
const cell = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");

async function importLegacy(store, from) {
  const { fetchLegacy } = await import("../src/legacy.js");
  const old = await fetchLegacy(from);
  // Importing twice must not undo what the new scraper has learned since.
  const have = new Set((await store.loadJobs()).map((j) => j.id));
  const jobs = old.jobs.filter((j) => !have.has(j.id));
  await store.saveJobs(jobs);
  const scored = await store.latestScores();
  const scores = Object.fromEntries(Object.entries(old.scores).filter(([id]) => !scored.has(id)));
  const { saved, rejected } = await store.addScores(scores, "carried over from the old pipeline");
  const tracked = new Set(await store.trackedIds());
  let types = 0;
  for (const { id, ...change } of old.tracking) if (!tracked.has(id)) { await store.track(id, change); types++; }
  return { roles: jobs.length, already_there: old.jobs.length - jobs.length, scores: saved, scores_rejected: rejected.length, types };
}
const importLine = (r) => `Imported ${r.roles} roles (${r.already_there} already there), ${r.scores} head-hunt scores and ${r.types} corrected types`;

const COMMANDS = {
  async boards(o) {
    const tonight = new Set(boardsFor().map(boardKey));
    emit(o, BOARDS, BOARDS.map((b) => `${tonight.has(boardKey(b)) ? "tonight" : "       "}  ${pad(b.tier, 5)} ${pad(b.platform, 16)} ${b.name}`).join("\n"));
  },

  async probe(o) {
    const { readBoards } = await import("../src/scrape.js");
    const { CANDIDATES } = await import("../src/candidates.js");
    const boards = o.candidates ? CANDIDATES : pickBoards(o);
    const http = createHttp();
    const t0 = Date.now();
    const results = await readBoards(boards, http, { log });
    const rows = results.map((r) => ({
      board: r.key, outcome: r.outcome, http_status: r.http_status ?? null, fetched: r.fetched, kept: r.kept, complete: r.complete, seconds: Math.round(r.ms / 1000),
      detail: r.detail ?? null, kept_titles: r.jobs.slice(0, 5).map((j) => j.title), left_out: r.others || [],
    }));
    const okay = rows.filter((r) => r.outcome === "ok");
    const line = `${okay.length} of ${rows.length} boards answered in ${Math.round((Date.now() - t0) / 1000)}s, ${http.stats.requests} requests, ${http.stats.retries} retries, ${http.stats.pauses} pauses`;
    if (o.github) {
      const by = {};
      for (const r of rows) {
        const p = (by[r.board.split(":")[0]] ||= {});
        const k = r.http_status && r.outcome !== "ok" ? `${r.outcome} ${r.http_status}` : r.outcome;
        p[k] = (p[k] || 0) + 1;
      }
      annotate("notice", "Probe result", [line, ...Object.entries(by).map(([p, c]) => `${p}: ${Object.entries(c).map(([k, n]) => `${n} ${k}`).join(", ")}`)]);
      const bad = rows.filter((r) => r.outcome !== "ok");
      for (let i = 0; i < bad.length && i < 90; i += 30) annotate("notice", `Failing boards ${i + 1}`, bad.slice(i, i + 30).map((r) => `${r.board} | ${r.detail}`));
      annotate("notice", "Boards that answered", okay.map((r) => `${r.board} ${r.fetched}/${r.kept}${r.complete ? "" : " partial"}`));
      const none = okay.filter((r) => r.fetched && !r.kept && r.left_out.length);
      annotate("notice", "Poland roles, none kept", none.map((r) => `${r.board}: ${r.left_out.join(" / ")}`));
      githubSummary(`## Probe\n\n${line}\n\n| Board | Outcome | Read | Kept | Detail |\n|---|---|---|---|---|\n${rows.map((r) => `| ${cell(r.board)} | ${r.outcome} | ${r.fetched} | ${r.kept} | ${cell(r.detail)} |`).join("\n")}`);
    }
    emit(o, { summary: line, boards: rows },
      `${rows.map((r) => `${pad(r.outcome, 13)} ${pad(r.board, 44)} ${pad(`${r.fetched} read`, 10)} ${pad(`${r.kept} kept`, 9)} ${r.outcome === "ok" ? (r.complete ? "" : "partial") : r.detail}`).join("\n")}\n\n${line}`);
  },

  async discover(o) {
    const { discover } = await import("../src/discover.js");
    // Workday answers most of these requests with "too many requests", and each
    // refusal costs minutes. `scrape` still tries it.
    const boards = pickBoards(o).filter((b) => b.platform !== "workday");
    let skip = new Set();
    if (o.skip) {
      try { skip = new Set(JSON.stringify(JSON.parse(readFileSync(o.skip, "utf8"))).match(/"(?:id|url)":"[^"]+"/g)?.map((m) => m.split('":"')[1].slice(0, -1))); } catch (err) { throw new Usage(`could not read ${o.skip}: ${err.message}`); }
    }
    const out = await discover({ boards, http: createHttp({ budgetMs: 25 * 60_000 }), log, skip, days: number(o.days, "days"), min: number(o.min, "min"), short: !!o.brief });
    const c = out.counts;
    emit(o, out, [`${out.boards.ok} of ${out.boards.read} boards read, ${c.listed} jobs listed, ${c.fitting} fit his kind of role`,
      `Left out: ${c.only_in_poland} only take people in Poland, ${c.in_polish} written in Polish, ${c.other_language} need another language, ${c.duplicates} duplicates, ${c.low} low score`,
      ...out.roles.map((r) => `${pad(r.score, 4)} ${pad(r.company, 28)} ${r.title} | ${r.location} | ${r.apply_url || r.url}`)].join("\n"));
  },

  async scrape(o) {
    const { scrape } = await import("../src/scrape.js");
    const boards = pickBoards(o);
    const maxChecks = number(o["max-checks"], "max-checks");
    const s = await withStore(async (store) => {
      await store.migrate();
      if (o["first-import"] && !(await store.hasJobs())) log(importLine(await importLegacy(store, o.from)));
      return scrape({ store, http: createHttp({ budgetMs: 75 * 60_000 }), boards, log,
        // Only a full run says whether the nightly scrape is healthy.
        kind: o.board || o.platform ? "scrape-part" : "scrape", ...(maxChecks === undefined ? {} : { maxChecks }) });
    });
    const text = [
      `${s.boards_ok} of ${s.boards_read} boards read (${s.boards_total} in total)`,
      ...s.boards_failed.map((b) => `  failed: ${b.board}: ${b.detail}`),
      `${s.added.length} new, ${s.newly_closed.length} closed, ${s.reopened.length} reopened, ${s.reposts} reposts kept their score`,
      `Roles now: ${s.states.open} open, ${s.states.unconfirmed} unconfirmed, ${s.states.closed} closed`,
    ].join("\n");
    if (o.github) {
      annotate(s.ok ? "notice" : "error", s.ok ? "Scrape finished" : "Scrape failed: most boards could not be read", text.split("\n").slice(0, 40));
      githubSummary(`## Scrape\n\n${text.split("\n").map((l) => (l.startsWith("  ") ? `  - ${l.trim()}` : `- ${l}`)).join("\n")}\n\n${s.added.length ? `### New\n${s.added.map((a) => `- ${a}`).join("\n")}\n` : ""}${s.newly_closed.length ? `### Closed\n${s.newly_closed.map((c) => `- ${c.company}: ${c.title} (${c.reason})`).join("\n")}` : ""}`);
    }
    emit(o, s, text);
    return s.ok ? 0 : 1;
  },

  async import(o) {
    const out = await withStore(async (store) => { await store.migrate(); return importLegacy(store, o.from); });
    emit(o, out, importLine(out));
  },

  async export(o) {
    const { listItem, loadView } = await import("../src/view.js");
    const roles = (await withDb((db) => loadView(db))).map(listItem).filter((r) => !o.group || r.group === o.group);
    if ((o.format || "json") === "json") return emit({ ...o, json: true }, roles);
    if (o.format !== "csv") throw new Usage("--format is json or csv");
    const cols = ["group", "score", "score_kind", "verdict", "company", "title", "place", "state", "confirmed_at", "posted_at", "gap", "url", "id"];
    emit({ out: o.out }, null, [cols.join(","), ...roles.map((r) => cols.map((c) => escapeCsv(r[c])).join(","))].join("\n"));
  },

  async headhunt(o, [action, file]) {
    if (action === "pull") {
      const { shortlist } = await import("../src/headhunt.js");
      const min = number(o.min, "min");
      const out = await withDb((db) => shortlist(db, { ...(min === undefined ? {} : { min }), short: !!o.brief }));
      if (o.new) out.roles = out.roles.filter((r) => r.needs_scoring);
      return emit({ ...o, json: true }, out);
    }
    if (action === "push" && file) {
      const store = await import("../src/store.js");
      let body;
      try { body = JSON.parse(readFileSync(file === "-" ? 0 : file, "utf8")); } catch (err) { throw new Usage(`could not read ${file}: ${err.message}`); }
      const out = await withDb((db) => store.addScores(db, body.results || body, body.note));
      emit(o, out, `Saved ${out.saved} scores${out.rejected.length ? `, rejected ${out.rejected.join(", ")}` : ""}`);
      return out.rejected.length ? 1 : 0;
    }
    throw new Usage("headhunt pull, or headhunt push <file>");
  },

  async track(o, [id]) {
    if (!id) throw new Usage("track needs a role id");
    const store = await import("../src/store.js");
    const change = store.cleanChange({ id, ...(o.status === undefined ? {} : { status: o.status }), ...(o.note === undefined ? {} : { note: o.note }), ...(o["applied-on"] === undefined ? {} : { applied_on: o["applied-on"] }) });
    if (typeof change === "string") throw new Usage(change);
    const out = await withDb(async (db) => {
      const job = await store.loadJob(db, id);
      if (!job) throw new Usage(`no role with id ${id}`);
      return { ...(await store.track(db, id, change)), role: `${job.company}: ${job.title}` };
    });
    emit(o, out, `${out.role}: ${out.status}${out.applied_on ? ` on ${out.applied_on}` : ""}${out.note ? ` (${out.note})` : ""}`);
  },

  async status(o) {
    const { statusOf } = await import("../src/status.js");
    const s = await withDb(statusOf);
    emit(o, s, [s.verdict, ...(s.last_run ? [`Last scrape ${s.last_run.finished_at}`] : []),
      ...s.boards_failing.map((b) => `  ${pad(b.board, 44)} ${b.detail} (last answered ${b.last_ok?.slice(0, 10) || "never"})`)].join("\n"));
  },

  async migrate(o) {
    await withDb(migrate);
    emit(o, { ok: true }, "Database tables are up to date");
  },
};

async function main() {
  let parsed;
  try { parsed = parseArgs({ options: OPTIONS, allowPositionals: true }); } catch (err) { throw new Usage(err.message); }
  const { values, positionals: [command, ...rest] } = parsed;
  if (values.help || !command) { console.log(HELP); return command || values.help ? 0 : 2; }
  if (!Object.hasOwn(COMMANDS, command)) throw new Usage(`unknown command "${command}"`);
  return (await COMMANDS[command](values, rest)) ?? 0;
}

main().then((code) => { process.exitCode = code; }, (err) => {
  console.error(err instanceof Usage ? `${err.message}\nRun "pipeline --help" for the commands.` : `Failed: ${err.message}`);
  process.exitCode = err instanceof Usage ? 2 : 1;
});
