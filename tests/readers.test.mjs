import { JOB_BOARD_READERS } from "../src/jobboards.js";
import test from "node:test";
import assert from "node:assert/strict";
import { READERS, relativeDate } from "../src/platforms/readers.js";
import { BOARDS, boardKey, boardsFor } from "../src/boards.js";
import { CANDIDATES } from "../src/candidates.js";
import { keep } from "../src/filters.js";
import { fakeNet } from "./helpers.mjs";

test("SmartRecruiters asks for Poland only and reads past the first 100", async () => {
  const page = (offset) => Array.from({ length: offset === 0 ? 100 : 30 }, (_, i) => ({ id: offset + i, name: "Consultant", company: { identifier: "InPost" }, location: { city: "Warsaw", country: "pl" }, releasedDate: "2026-12-01" }));
  const { http, calls } = fakeNet({ "https://api.smartrecruiters.com/*": (url) => ({ body: { totalFound: 130, content: page(Number(new URL(url).searchParams.get("offset"))) } }) });
  const r = await READERS.smartrecruiters({ name: "InPost", slug: "inpost" }, http);
  assert.equal(r.jobs.length, 130);
  assert.equal(r.complete, true);
  assert.ok(calls.every((c) => c.url.includes("country=pl")));
  assert.ok(keep(r.jobs[0]), r.jobs[0].location);
});

test("Workday reads every page and keeps the city from the link", async () => {
  const { http } = fakeNet({
    "https://citi.wd5.myworkdayjobs.com/wday/cxs/citi/2/jobs": (_, init) => {
      const { offset } = JSON.parse(init.body);
      const n = offset === 0 ? 20 : 3;
      return { body: { total: offset ? 0 : 23, jobPostings: Array.from({ length: n }, (_, i) => ({ title: "Business Analyst", externalPath: `/job/Warsaw--Poland/BA_${offset + i}`, locationsText: "3 Locations", postedOn: "Posted 30+ Days Ago" })) } };
    },
  });
  const r = await READERS.workday({ name: "Citi", host: "citi.wd5.myworkdayjobs.com", tenant: "citi", site: "2" }, http);
  assert.equal(r.jobs.length, 23);
  assert.equal(r.complete, true);
  assert.equal(r.jobs[0].location, "Warsaw Poland");
  assert.equal(r.jobs[0].url, "https://citi.wd5.myworkdayjobs.com/2/job/Warsaw--Poland/BA_0");
});

test("a refused board throws; it does not come back as an empty list", async () => {
  const { http } = fakeNet({ "https://*": { status: 403 } });
  await assert.rejects(READERS.workday({ name: "Citi", host: "citi.wd5.myworkdayjobs.com", tenant: "citi", site: "2" }, http), { kind: "refused", status: 403 });
});

test("an answer in the wrong shape is an error, not zero jobs", async () => {
  const { http } = fakeNet({ "https://*": { body: { error: "moved" } } });
  for (const [platform, board] of [["greenhouse", { slug: "x" }], ["ashby", { slug: "x" }], ["traffit", { slug: "x" }], ["workable", { slug: "x" }], ["phenom", { host: "h.com" }], ["oracle", { host: "h.oraclecloud.com", site: "S" }]]) {
    await assert.rejects(READERS[platform]({ name: "X", ...board }, http), { kind: "bad_data" }, platform);
  }
});

test("a Teamtailor feed stuck at 100 items is reported as partial", async () => {
  const items = Array.from({ length: 100 }, (_, i) => `<item><title>Analyst ${i}</title><link>https://careers.x.com/jobs/${i}</link><tt:city>Warsaw</tt:city><pubDate>Mon, 07 Dec 2026 10:00:00 +0100</pubDate><description>&lt;p&gt;Hi&lt;/p&gt;</description></item>`).join("");
  const { http } = fakeNet({ "https://careers.x.com/*": { body: `<rss><channel>${items}</channel></rss>` } });
  const r = await READERS.teamtailor({ name: "X", host: "careers.x.com" }, http);
  assert.equal(r.jobs.length, 100);
  assert.equal(r.complete, false);
  assert.equal(r.jobs[0].description, "Hi");
  assert.equal(r.jobs[0].posted_at, "2026-12-07T09:00:00.000Z");
});

test("Traffit reads the next page", async () => {
  const { http } = fakeNet({ "https://jit.traffit.com/public/job_posts/published": (_, init) => {
    const p = Number(init.headers["x-request-current-page"]);
    return { body: Array.from({ length: p === 1 ? 100 : 12 }, (_, i) => ({ id: p * 1000 + i, advert: { name: "PMO Analyst", values: [{ field_id: "geolocation", value: '{"locality":"Gdańsk","country":"Poland"}' }] }, valid_start: "2026-12-01 10:00:00" })) };
  } });
  const r = await READERS.traffit({ name: "Jit", slug: "jit" }, http);
  assert.equal(r.jobs.length, 112);
  assert.equal(r.complete, true);
});

test("SuccessFactors rows give title, link, city and date", async () => {
  const row = '<tr class="data-row"><td><a class="jobTitle-link fontcolor" href="/Poland/job/Warszawa-Business-Analyst-00/144/">Business Analyst &amp; PMO</a><span class="jobLocation">Warszawa, PL</span><span class="jobDate">Dec 1, 2026</span></td></tr>';
  const { http, calls } = fakeNet({ "https://careers.ey.com/*": { body: `<table id="searchresults">${row}</table>` } });
  const r = await READERS.successfactors({ name: "EY", host: "careers.ey.com", path: "/ey" }, http);
  assert.equal(r.jobs[0].title, "Business Analyst & PMO");
  assert.equal(r.jobs[0].location, "Warszawa, PL | Poland");
  assert.match(calls[0].url, /careers\.ey\.com\/ey\/search\//);
});

test("one bad date does not lose the board", async () => {
  const { http } = fakeNet({ "https://api.lever.co/*": { body: [{ text: "Consultant", hostedUrl: "https://jobs.lever.co/x/1", categories: { location: "Warsaw" }, createdAt: "nonsense" }] } });
  const r = await READERS.lever({ name: "X", slug: "x" }, http);
  assert.equal(r.jobs[0].posted_at, null);
});

test("relative Workday dates", () => {
  const now = Date.parse("2026-12-23T00:00:00Z");
  assert.equal(relativeDate("Posted Today", now).slice(0, 10), "2026-12-23");
  assert.equal(relativeDate("Posted 12 Days Ago", now).slice(0, 10), "2026-12-11");
  assert.equal(relativeDate("Posted 30+ Days Ago", now), null, "could be a year");
  assert.equal(relativeDate("", now), null);
});

test("the registry: no duplicates, a reader for every platform", () => {
  const keys = BOARDS.map(boardKey);
  assert.equal(new Set(keys).size, keys.length);
  for (const b of [...BOARDS, ...CANDIDATES]) assert.ok(({ ...READERS, ...JOB_BOARD_READERS })[b.platform], b.platform);
});

test("every board is read within four nights, core boards every night", () => {
  const seen = new Set();
  for (let d = 0; d < 4; d++) {
    const night = boardsFor(new Date(Date.UTC(2026, 11, 23 + d))).map(boardKey);
    for (const b of BOARDS) if (b.tier === "core") assert.ok(night.includes(boardKey(b)));
    night.forEach((k) => seen.add(k));
  }
  assert.equal(seen.size, BOARDS.length);
});

test("filters: Polish classes in the body no longer drop a role", () => {
  const job = { title: "Business Analyst", location: "Warsaw", description: "We offer Polish language classes" };
  assert.ok(keep(job));
  assert.ok(!keep({ ...job, title: "Business Analyst with German" }));
  assert.ok(!keep({ ...job, location: "Berlin" }));
});

test("Oracle and Phenom sites that return short pages are still read to the end", async () => {
  const many = (from, make) => Array.from({ length: Math.max(0, Math.min(25, 60 - from)) }, (_, i) => make(from + i));
  const { http } = fakeNet({
    "https://b.oraclecloud.com/*": (url) => {
      const from = Number(decodeURIComponent(url).match(/offset=(\d+)/)[1]);
      return { body: { items: [{ TotalJobsCount: 60, requisitionList: many(from, (i) => ({ Id: i, Title: "BA", PrimaryLocation: "Wroclaw, Poland" })) }] } };
    },
    "https://p.com/widgets": (_, init) => ({ body: { refineSearch: { totalHits: 60, data: { jobs: many(JSON.parse(init.body).from, (i) => ({ jobId: i, title: "BA", city: "Warsaw" })) } } } }),
  });
  for (const r of [await READERS.oracle({ name: "BNY", host: "b.oraclecloud.com", site: "BNY" }, http), await READERS.phenom({ name: "P", host: "p.com" }, http)]) {
    assert.equal(r.jobs.length, 60);
    assert.equal(r.complete, true);
  }
});

test("an undated EY job is dated by its number", async () => {
  const row = (id) => `<tr class="data-row"><td><a class="jobTitle-link" href="/ey/job/Warszawa-Consultant/${id}/">Consultant ${id}</a><span class="jobLocation">Warszawa, PL</span></td></tr>`;
  const { http } = fakeNet({ "https://careers.ey.com/*": { body: `<table id="searchresults">${row(1379068433)}${row(1467217233)}${row(1243802501)}</table>` } });
  const r = await READERS.successfactors({ name: "EY", host: "careers.ey.com", path: "/ey" }, http);
  assert.deepEqual(r.jobs.map((j) => j.posted_at && j.posted_at.slice(0, 10)), ["2026-10-23", null, null]);
});
