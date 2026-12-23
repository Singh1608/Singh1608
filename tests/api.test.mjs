import test from "node:test";
import assert from "node:assert/strict";
import { convertLegacy } from "../src/legacy.js";
import { buildView, detailOf, listItem, placeOf } from "../src/view.js";
import { shortlist } from "../src/headhunt.js";
import { addScores, cleanChange, latestScores, saveJobs } from "../src/store.js";
import { hashText } from "../src/scrape.js";
import { extractFeatures } from "../src/scoring/headhunter.js";
import { call, posting, testDb } from "./helpers.mjs";

const daysAgo = (n) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const job = (id, o = {}) => ({ id, company: "Capco", title: `Business Analyst ${id}`, url: `https://job-boards.greenhouse.io/capco/jobs/${id}`, location: "Warsaw, Poland", state: "open", misses: 0, text: posting(), text_hash: hashText(posting()), features: extractFeatures(posting()), first_seen: daysAgo(3), ...o });
const deep = (score, verdict, o = {}) => ({ score, verdict, ...o });

test("roles read in full lead; the automatic score is only an estimate", () => {
  const v = buildView([job("auto"), job("low", { company: "GFT" }), job("top", { company: "Citi" }), job("no", { company: "BNY" })],
    new Map([["low", deep(56, "APPLY")], ["top", deep(83, "APPLY + TAILOR")], ["no", deep(30, "SKIP")]]));
  assert.deepEqual(v.map((r) => [r.id, r.group, r.score_kind]), [["top", "apply", "read"], ["low", "apply", "read"], ["auto", "unread", "estimate"], ["no", "low", "read"]]);
});

test("closed and excluded roles leave the shortlist whatever they score", () => {
  const v = buildView([job("c", { state: "closed" }), job("l", { features: { ...extractFeatures(posting()), languages_required: ["Polish"] } }), job("g", { gated_reason: "aggregator" })],
    new Map([["c", deep(90, "APPLY + TAILOR")], ["l", deep(80, "APPLY")]]));
  assert.deepEqual(v.map((r) => [r.id, r.group]), [["l", "excluded"], ["c", "closed"]]);
  assert.equal(v[0].excluded, "posting requires Polish");
});

test("the same title twice is one card, and one employer gets five places", () => {
  const v = buildView([...Array(7)].map((_, i) => job(String(i), { title: i < 2 ? "Same Role (m/f)" : `Role ${i} Business Analyst` })), new Map());
  assert.equal(v.filter((r) => !r.held_back).length, 5);
  assert.equal(v.filter((r) => /same title/.test(r.held_back || "")).length, 1);
  assert.equal(v.filter((r) => r.similar === 1).length, 1);
});

test("places are readable", () => {
  assert.equal(placeOf({ location: "WARSZAWA | Poland", url: "https://x.com/a", features: { mode: "hybrid" } }), "Warsaw · hybrid");
  assert.equal(placeOf({ location: null, title: "BA", url: "https://jobs.gft.com/Poland/job/Krak%C3%B3w-Senior-PMO/1" }), "Kraków");
  assert.equal(placeOf({ location: "Poland", title: "BA", url: "https://x.com/a" }), "Poland");
});

test("list items stay small; details carry the breakdown", () => {
  const [r] = buildView([job("a")], new Map([["a", deep(70, "APPLY + TAILOR", { gap: "SQL" })]]));
  assert.ok(JSON.stringify(listItem(r)).length < 700);
  const d = detailOf(r);
  assert.equal(d.reading.gap, "SQL");
  assert.ok(d.estimate.parts.skills && d.ats.total > 0);
});

test("the head-hunt gets stored text and is asked only for what changed", async () => {
  const db = await testDb();
  await saveJobs(db, [job("new"), job("done", { company: "GFT" }), job("changed", { company: "Citi", state: "unconfirmed" })]);
  await addScores(db, { done: deep(60, "APPLY", { text_hash: hashText(posting()) }), changed: deep(61, "APPLY", { text_hash: "old" }) });
  const out = await shortlist(db, { short: true, urls: ["https://unknown.com/x"] });
  const need = Object.fromEntries(out.roles.map((r) => [r.id, r.needs_scoring]));
  assert.deepEqual(need, { new: true, done: false, changed: true });
  assert.equal(out.roles.find((r) => r.id === "changed").state, "unknown", "the routine's word for unconfirmed");
  assert.match(out.roles[0].text, /3-5 years/);
  assert.deepEqual(out.unknown_urls, ["https://unknown.com/x"]);
});

test("importing the old data trusts its closures, not its 'live' flag", async () => {
  const { jobs, scores, tracking } = convertLegacy({ jobs: [
    { id: "a", company: "Citi", title: "BA", url: "https://x/1", found_at: "2026-10-01", closed: null, actionable: true, deep: { score: 83, verdict: "APPLY + TAILOR", text_hash: "h", scored_at: "2026-11-01T00:00:00Z" }, excluded: null },
    { id: "b", company: "Capco", title: "TOM", url: "https://x/2", closed: { reason: "gone", since: "2026-12-15" }, excluded: "posting requires Polish and German" },
  ] }, { categories: { a: "pmo" } });
  assert.deepEqual(jobs.map((j) => [j.state, j.board]), [["unconfirmed", "workday:Citi"], ["closed", "greenhouse:Capco"]]);
  assert.deepEqual(jobs[1].features.languages_required, ["Polish", "German"]);
  assert.deepEqual(tracking, [{ id: "a", category: "pmo" }]);
  const db = await testDb();
  await saveJobs(db, jobs);
  assert.equal((await addScores(db, scores)).saved, 1);
  assert.equal((await latestScores(db)).get("a").scored_at, "2026-11-01T00:00:00.000Z");
});

test("tracking changes are validated", () => {
  assert.deepEqual(cleanChange({ id: "a", status: "applied", junk: 1 }), { status: "applied" });
  assert.deepEqual(cleanChange({ id: "a", note: "" }), { note: null });
  for (const bad of [null, {}, { id: "a" }, { id: "a", status: "hired" }, { id: "a", applied_on: "yesterday" }, { id: "a", applied_on: "2026-13-40" }, { id: "a", category: "x" }, { id: "a", note: "x".repeat(5000) }]) {
    assert.equal(typeof cleanChange(bad), "string", JSON.stringify(bad));
  }
});

test("private endpoints need the edit key, and production never falls back to old data", async () => {
  const saved = { ...process.env };
  try {
    delete process.env.DATABASE_URL;
    process.env.PIPELINE_EDIT_KEY = "right";
    const { default: jobs } = await import("../api/jobs.js");
    const { default: tracking } = await import("../api/tracking.js");
    const { default: headhunt } = await import("../api/headhunt.js");
    const { default: outreach } = await import("../api/outreach.js");
    process.env.VERCEL_ENV = "production";
    assert.equal((await call(jobs)).code, 503);
    process.env.DATABASE_URL = "postgres://nobody@127.0.0.1:1/x";
    for (const h of [tracking, headhunt, outreach]) {
      assert.equal((await call(h)).code, 401);
      assert.equal((await call(h, { key: "wrong", method: "POST", body: {} })).code, 401);
    }
    const down = await call(jobs);
    assert.equal(down.code, 503);
    assert.ok(!/127\.0\.0\.1/.test(JSON.stringify(down.body)), "errors do not leak the database address");
  } finally { process.env = saved; }
});

test("nothing posted more than 60 days ago is listed or sent to the head-hunt", async () => {
  const jobs = [
    job("fresh", { posted_at: daysAgo(59) }),
    job("stale", { company: "Citi", posted_at: daysAgo(62) }),
    job("reposted", { company: "GFT", posted_at: daysAgo(5), first_seen: daysAgo(90) }),
    job("undated", { company: "BNY", first_seen: daysAgo(90) }),
  ];
  const v = buildView(jobs, new Map([["stale", deep(83, "APPLY + TAILOR")]]));
  assert.deepEqual(Object.fromEntries(v.map((r) => [r.id, r.group])), { fresh: "unread", reposted: "unread", stale: "old", undated: "old" });
  const db = await testDb();
  await saveJobs(db, jobs);
  const s = await shortlist(db, { min: 0, ids: ["stale"] });
  assert.deepEqual(s.roles.map((r) => r.id).sort(), ["fresh", "reposted"]);
});

test("a role that may be gone never hides one confirmed open", () => {
  const same = { title: "PMO Consultant", company: "Capco" };
  const v = buildView([job("gone", { ...same, state: "unconfirmed" }), job("open", same)], new Map([["gone", deep(80, "APPLY + TAILOR")], ["open", deep(60, "APPLY")]]));
  const by = Object.fromEntries(v.map((r) => [r.id, r.held_back]));
  assert.equal(by.open, null);
  assert.ok(by.gone);
});
