import test from "node:test";
import assert from "node:assert/strict";
import { checkPosting } from "../src/platforms/posting.js";
import { carryScores, decideState, scrape } from "../src/scrape.js";
import { addScores, latestScores, saveJobs, loadJob, loadJobs, track, loadTracking, lastRun, boardHealth } from "../src/store.js";
import { jobId } from "../src/filters.js";
import { shortlist } from "../src/headhunt.js";
import { statusOf } from "../src/status.js";
import { fakeNet, posting, testDb } from "./helpers.mjs";

const at = "2026-12-23T01:00:00Z";
const CAPCO = { name: "Capco", platform: "greenhouse", tier: "core", slug: "capco" };
const CITI = { name: "Citi", platform: "workday", tier: "core", host: "citi.wd5.myworkdayjobs.com", tenant: "citi", site: "2" };
const GH = "https://boards-api.greenhouse.io/v1/boards/capco/jobs?content=true";
const ghJob = (id, title = "Business Analyst (Banking)", content = posting()) => ({ title, absolute_url: `https://job-boards.greenhouse.io/capco/jobs/${id}`, location: { name: "Warsaw, Poland" }, content, first_published: "2026-12-01T00:00:00Z" });
const ID = (n) => jobId("Capco", `https://job-boards.greenhouse.io/capco/jobs/${n}`);
const night = (n) => () => new Date(Date.UTC(2026, 11, 20 + n, 1));

test("a Workday page that answers 200 proves nothing", async () => {
  const link = "https://citi.wd5.myworkdayjobs.com/2/job/Warsaw/BA_1";
  const api = "https://citi.wd5.myworkdayjobs.com/wday/cxs/citi/2/job/Warsaw/BA_1";
  const shell = { body: "<html><div id=root></div></html>" };
  let r = await checkPosting(link, fakeNet({ [link]: shell, [api]: { status: 403 } }).http);
  assert.equal(r.state, "unconfirmed");
  assert.match(r.reason, /refused.*403/);
  r = await checkPosting(link, fakeNet({ [link]: shell, [api]: { status: 404 } }).http);
  assert.equal(r.state, "closed");
  r = await checkPosting(`${link}/apply`, fakeNet({ [api]: { body: { jobPostingInfo: { startDate: "2026-07-20", jobDescription: "<p>Hi</p>" } } } }).http);
  assert.equal(r.state, "open");
  assert.equal(r.posted_at.slice(0, 10), "2026-07-20");
});

test("careers pages: closure notices, expiry dates, redirects and empty shells", async () => {
  const P = "https://careers.example.com/job/123";
  const check = (body, extra = {}) => checkPosting(P, fakeNet({ [P]: { body, ...extra } }).http);
  assert.equal((await check(`<p>The position has been filled</p>${posting()}`)).state, "closed");
  assert.equal((await check("<main>Ta oferta pracy wygasła</main>")).state, "closed");
  assert.equal((await check(`<script type="application/ld+json">{"@type":"JobPosting","validThrough":"2026-08-01"}</script>${posting()}`)).state, "closed");
  assert.equal((await check(posting(), { url: "https://careers.example.com/careers/" })).state, "closed");
  assert.equal((await check(`<p>Applications close on 30 June.</p>${posting()}`)).state, "open");
  assert.equal((await check("<div id=app></div>")).state, "unconfirmed");
  assert.equal((await check("", { status: 403 })).state, "unconfirmed");
  assert.equal((await check("", { status: 410 })).state, "closed");
});

test("deciding open or closed", () => {
  const job = { state: "open", confirmed_at: "2026-12-10T00:00:00Z", state_source: "employer's board" };
  const s = (o) => decideState(job, { listed: false, misses: 0, check: null, at, ...o }).state;
  assert.equal(s({ listed: true }), "open");
  assert.equal(s({ listed: true, check: { state: "closed", source: "careers page", reason: "filled" } }), "closed", "a closure notice beats a listing");
  assert.equal(s({ misses: 1 }), "unconfirmed", "one miss is not enough to close");
  assert.equal(s({ misses: 2 }), "closed");
  assert.equal(s({ misses: 2, check: { state: "open", source: "careers page" } }), "closed", "the old bug: a dead page answering 200 revived the role");
  assert.equal(s({ misses: 2, check: { state: "open", source: "Workday" } }), "open", "the platform itself says it is open");
  assert.equal(s({ check: { state: "unconfirmed", reason: "refused" } }), "unconfirmed");
  const fresh = { ...job, confirmed_at: "2026-12-22T01:00:00Z" };
  assert.equal(decideState(fresh, { listed: false, misses: 0, check: { state: "unconfirmed" }, at }).state, "open", "one bad night does not unsettle a role confirmed yesterday");
});

test("a full week: found, confirmed, missing, closed, listed again", async () => {
  const db = await testDb();
  let list = [ghJob(1), ghJob(2, "Transformation Consultant")];
  const page = { status: 200, body: posting() };
  const net = () => fakeNet({ [GH]: () => ({ body: { jobs: list } }), "https://boards-api.greenhouse.io/v1/boards/capco/jobs/*": { status: 503 }, "https://job-boards.greenhouse.io/*": page });
  const run = (n) => scrape({ db, http: net().http, boards: [CAPCO], now: night(n) });

  let r = await run(0);
  assert.equal(r.added.length, 2);
  let j = await loadJob(db, ID(1));
  assert.equal(j.state, "open");
  assert.equal(j.location, "Warsaw, Poland", "location is saved; the old build dropped it for every role");
  assert.ok(j.features.has_text);
  assert.equal(j.first_seen, "2026-12-20");

  list = [ghJob(2, "Transformation Consultant")];
  await run(1);
  j = await loadJob(db, ID(1));
  assert.deepEqual([j.state, j.misses], ["unconfirmed", 1]);

  r = await run(2);
  j = await loadJob(db, ID(1));
  assert.equal(j.state, "closed");
  assert.match(j.state_reason, /not on the employer's board/);
  assert.equal(r.newly_closed.length, 1);

  r = await run(3);
  assert.equal(r.newly_closed.length, 0, "closed once, reported once");

  list = [ghJob(1), ghJob(2, "Transformation Consultant")];
  r = await run(4);
  j = await loadJob(db, ID(1));
  assert.deepEqual([j.state, j.closed_at, r.reopened.length, j.first_seen], ["open", null, 1, "2026-12-20"]);
  assert.equal((await loadJobs(db)).length, 2);
});

test("a refusing platform leaves its roles unconfirmed, never closed, and the run says why", async () => {
  const db = await testDb();
  const api = "https://citi.wd5.myworkdayjobs.com/wday/cxs/citi/2/jobs";
  const detail = "https://citi.wd5.myworkdayjobs.com/wday/cxs/citi/2/job/*";
  const ok = fakeNet({
    [api]: { body: { total: 1, jobPostings: [{ title: "Senior Business Analyst", externalPath: "/job/Warsaw/BA_1", postedOn: "Posted Today" }] } },
    [detail]: { body: { jobPostingInfo: { startDate: "2026-12-01", jobDescription: posting() } } },
  });
  let r = await scrape({ db, http: ok.http, boards: [CITI, CAPCO], now: night(0) });
  assert.equal(r.boards_ok, 1);
  let [job] = await loadJobs(db, { withText: true });
  assert.equal(job.state, "open");
  assert.ok(job.text.length > 400, "text read from the posting itself");
  assert.equal(job.posted_at.slice(0, 10), "2026-12-01", "the real date replaces 'Posted Today'");

  for (const n of [1, 2, 3, 4]) r = await scrape({ db, http: fakeNet({ "https://*": { status: 403 } }).http, boards: [CITI, CAPCO], now: night(n) });
  [job] = await loadJobs(db);
  assert.equal(job.state, "unconfirmed");
  assert.equal(job.misses, 0);
  assert.equal(r.ok, false, "a night when nothing could be read is a failed night");
  const s = await statusOf(db);
  assert.match(s.verdict, /FAILED/);
  assert.equal(s.boards_failing_by_platform.workday.outcomes["refused 403"], 1);
  assert.ok((await boardHealth(db)).find((b) => b.board === "workday:Citi").last_ok, "remembers when it last answered");
});

test("a partial list never counts against a role", async () => {
  const db = await testDb();
  const feed = (n, from) => ({ body: `<rss>${Array.from({ length: n }, (_, i) => `<item><title>PMO Consultant ${from + i}</title><link>https://careers.gft.com/jobs/${from + i}-x</link><tt:city>Warsaw</tt:city><description>${posting()}</description></item>`).join("")}</rss>` });
  const B = { name: "GFT", platform: "teamtailor", tier: "core", host: "careers.gft.com" };
  await scrape({ db, http: fakeNet({ "https://careers.gft.com/jobs.rss": feed(3, 1000) }).http, boards: [B], now: night(0) });
  const r = await scrape({ db, http: fakeNet({ "https://careers.gft.com/jobs.rss*": feed(100, 5000), "https://careers.gft.com/jobs/*": { status: 503 } }).http, boards: [B], now: night(1) });
  assert.equal(r.boards_failed.length, 0);
  assert.ok((await loadJobs(db)).filter((j) => j.url.includes("/100")).every((j) => j.misses === 0));
});

test("page noise does not send a role back for scoring; a real change does", async () => {
  const db = await testDb();
  const run = (content, n) => scrape({ db, http: fakeNet({ [GH]: { body: { jobs: [ghJob(1, undefined, content)] } } }).http, boards: [CAPCO], now: night(n) });
  await run(posting(), 0);
  const h = (await loadJob(db, ID(1))).text_hash;
  await run(`${posting()} Similar jobs: Tester`, 1);
  assert.equal((await loadJob(db, ID(1))).text_hash, h);
  await run("A completely different role in fund accounting, custody, depositary services and securities settlement operations. ".repeat(6), 2);
  assert.notEqual((await loadJob(db, ID(1))).text_hash, h);
});

test("a role listed again under a new link keeps its score", async () => {
  const db = await testDb();
  const run = (ids, n) => scrape({ db, http: fakeNet({ [GH]: { body: { jobs: ids.map((i) => ghJob(i)) } } }).http, boards: [CAPCO], now: night(n) });
  await run([1], 0);
  await addScores(db, { [ID(1)]: { score: 72, verdict: "APPLY + TAILOR", gap: "SQL", parts: {} } });
  const r = await run([2], 1);
  assert.equal(r.reposts, 1);
  const s = (await latestScores(db)).get(ID(2));
  assert.deepEqual([s.score, s.verdict, s.gap], [72, "APPLY + TAILOR", "SQL"]);
  assert.match(s.note, /listed again/);
  assert.deepEqual(carryScores([{ id: "a", company: "X", title: "T", text: "one two three" }], new Map()), {});
});

test("scores: bad ones refused, history kept, latest wins", async () => {
  const db = await testDb();
  let r = await addScores(db, { a: { score: 60, verdict: "APPLY", parts: { skills: { score: 30 }, bogus: { score: 9 } } }, b: { score: 200, verdict: "APPLY" }, c: { score: 50, verdict: "MAYBE" } }, "daily");
  assert.deepEqual([r.saved, r.rejected, r.total], [1, ["b", "c"], 1]);
  r = await addScores(db, { a: { score: 65, verdict: "APPLY" } });
  assert.equal(r.total, 1);
  assert.equal((await latestScores(db)).get("a").score, 65);
  assert.equal((await db.query("select count(*)::int n from deep_scores")).rows[0].n, 2);
});

test("tracking: fields change independently, and applying is dated", async () => {
  const db = await testDb();
  await track(db, "x", { note: "Spoke to Anna" });
  let t = await track(db, "x", { status: "applied" });
  assert.equal(t.note, "Spoke to Anna");
  assert.match(t.applied_on, /^\d{4}-\d\d-\d\d$/);
  t = await track(db, "x", { applied_on: "2026-12-01" });
  t = await track(db, "x", { status: "applied" });
  assert.equal(t.applied_on, "2026-12-01", "marking applied again keeps the date");
  t = await track(db, "x", { status: "new", category: "pmo" });
  assert.deepEqual([t.status, t.applied_on, t.category, t.note], ["new", null, "pmo", "Spoke to Anna"]);
  assert.equal((await loadTracking(db)).length, 1);
});

test("a crash mid-run is recorded as a failed run", async () => {
  const db = await testDb();
  const broken = { ...db, query: (sql, p) => (sql.startsWith("insert into jobs") ? Promise.reject(new Error("disk full")) : db.query(sql, p)) };
  await assert.rejects(scrape({ db: broken, http: fakeNet({ [GH]: { body: { jobs: [ghJob(1)] } } }).http, boards: [CAPCO] }), /disk full/);
  const run = await lastRun(db, "scrape");
  assert.deepEqual([run.ok, run.summary.error], [false, "disk full"]);
});

test("a score from the old build is adopted, not redone", async () => {
  const db = await testDb();
  await addScores(db, { [ID(1)]: { score: 60, verdict: "APPLY", text_hash: "old:abc" }, [ID(2)]: { score: 60, verdict: "APPLY" } });
  await scrape({ db, http: fakeNet({ [GH]: { body: { jobs: [ghJob(1), ghJob(2)] } } }).http, boards: [CAPCO], now: night(0) });
  const roles = Object.fromEntries((await shortlist(db)).roles.map((r) => [r.id, r]));
  const s = await latestScores(db);
  assert.equal(s.get(ID(1)).text_hash, (await loadJob(db, ID(1))).text_hash);
  assert.equal(s.get(ID(2)).text_hash, null);
  for (const r of Object.values(roles)) assert.equal(r.needs_scoring, r.id === ID(2));
});

test("a stored role with an old-style id is matched by its link", async () => {
  const db = await testDb();
  await saveJobs(db, [{ id: "url-old", company: "Capco", title: "BA", url: ghJob(1).absolute_url }]);
  const r = await scrape({ db, http: fakeNet({ [GH]: { body: { jobs: [ghJob(1)] } } }).http, boards: [CAPCO], now: night(0) });
  assert.equal(r.added.length, 0);
  assert.equal((await loadJob(db, "url-old")).state, "open");
});

test("a known role still on the board is open even if the filters would not pick it", async () => {
  const db = await testDb();
  const j = ghJob(1, "Fund Accounting Specialist");
  await saveJobs(db, [{ id: "seeded", company: "Capco", title: j.title, url: j.absolute_url, board: "greenhouse:Capco", misses: 1 }]);
  await scrape({ db, http: fakeNet({ [GH]: { body: { jobs: [j] } }, "https://*": { status: 503 } }).http, boards: [CAPCO], now: night(0) });
  const after = await loadJob(db, "seeded");
  assert.deepEqual([after.state, after.misses], ["open", 0]);
});

test("a plain title is judged on its posting, not on the title", async () => {
  const db = await testDb();
  const B = { name: "Netguru", platform: "successfactors", tier: "core", host: "jobs.netguru.com" };
  const row = (id, title) => `<tr class="data-row"><a class="jobTitle-link" href="/job/Warszawa-${id}/${id}/">${title}</a><span class="jobLocation">Warsaw</span><span class="jobDate">Dec 20, 2026</span></tr>`;
  const list = `<div class="searchresults">${row(1001, "Senior Project Manager")}${row(1002, "Project Manager")}${row(1003, "Senior HR Business Partner")}</div>`;
  let second = { status: 503 };
  const run = (n) => {
    const net = fakeNet({
      "https://jobs.netguru.com/search/*": { body: list },
      "https://jobs.netguru.com/job/Warszawa-1001/*": { body: posting() },
      "https://jobs.netguru.com/job/Warszawa-1002/*": () => second,
    });
    return scrape({ db, http: net.http, boards: [B], now: night(n) }).then((r) => ({ r, asked: net.calls.map((c) => c.url) }));
  };
  const get = async (id) => (await loadJobs(db, { withText: true })).find((j) => j.url.includes(id));
  const { r } = await run(0);
  assert.equal((await get(1001)).gated_reason, null);
  assert.ok((await get(1001)).text);
  assert.deepEqual(r.added, ["Netguru: Senior Project Manager"]);
  assert.match((await get(1002)).gated_reason, /below the threshold/, "stays hidden while the posting cannot be read");
  assert.equal(await get(1003), undefined, "a title outside the track is still dropped");
  second = { body: posting("Another role.") };
  const next = await run(1);
  assert.ok(next.asked.some((u) => u.includes("1002")), "asked again the next night");
  assert.equal((await get(1002)).gated_reason, null);
});

test("a run over a few boards leaves the other boards' roles alone", async () => {
  const db = await testDb();
  await scrape({ db, http: fakeNet({ [GH]: { body: { jobs: [ghJob(1)] } } }).http, boards: [CAPCO], now: night(0) });
  const before = (await loadJobs(db))[0];
  const net = fakeNet({ "https://*": { status: 503 } });
  await scrape({ db, http: net.http, boards: [CITI], kind: "scrape-part", now: night(9) });
  const after = (await loadJobs(db))[0];
  assert.ok(!net.calls.some((c) => c.url.includes("greenhouse")));
  assert.deepEqual([after.state, after.state_reason, after.misses], [before.state, before.state_reason, 0]);
});
