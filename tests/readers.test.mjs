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

test("Bending Spoons: every posting comes from the one page, with its text", async () => {
  const list = [
    { id: "a1", jobTitle: "Associate general manager, Warsaw", status: "active", officeLocations: [{ title: "Warsaw (Poland)" }], highLevelDescription: "<p>Lead a business.</p>", responsibilities: ["<b>Shape the strategy.</b> Own it."], requirements: [{ title: "Drive", description: "You take ownership." }] },
    { id: "a2", jobTitle: "Old", status: "closed", officeLocations: [] },
  ];
  const { http } = fakeNet({ "https://opportunities.bendingspoons.com/*": { body: `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { list } } })}</script>` } });
  const r = await READERS.bendingspoons({ name: "Bending Spoons", host: "opportunities.bendingspoons.com" }, http);
  assert.equal(r.jobs.length, 1);
  assert.equal(r.jobs[0].url, "https://opportunities.bendingspoons.com/positions/a1");
  assert.match(r.jobs[0].description, /Shape the strategy[\s\S]*Drive: You take ownership/);
  assert.ok(keep(r.jobs[0]));
});

test("Deel: titles, links and cities from the list published for automated readers", async () => {
  const { http } = fakeNet({ "https://jobs.deel.com/klarna/llms.txt": { body: "# Klarna careers\n\n## Open jobs\n\n- [Strategy [EU] Manager](https://jobs.deel.com/klarna/job-details/x-1/overview): Warsaw, Milan · Full-time · Ops / Ops. Markdown: https://jobs.deel.com/klarna/job-details/x-1/overview.md.\n" } });
  const r = await READERS.deel({ name: "Klarna", slug: "klarna" }, http);
  assert.deepEqual(r.jobs.map((j) => [j.title, j.url, j.location]), [["Strategy [EU] Manager", "https://jobs.deel.com/klarna/job-details/x-1/overview", "Warsaw, Milan"]]);
});

test("Avature reads to the last page and dates the roles that fit", async () => {
  const row = (id, title) => `<article class="article article--result"><h3><a href="https://apply.deloittece.com/en_US/careers/JobDetail/x/${id}"> ${title} </a></h3><div class="article__header__text__subtitle"> <span> Warsaw - Poland </span> <span> Hybrid </span></div></article>`;
  const { http, calls } = fakeNet({
    "https://apply.deloittece.com/*": (url) => {
      const feed = url.match(/SearchJobs\/(\d+)\/feed/);
      if (feed) return { body: `<rss><item><title>t</title><link>https://apply.deloittece.com/careers/JobDetail/x/${feed[1]}</link><pubDate>Tue, 08 Dec 2026 00:00:00 +0000</pubDate></item></rss>` };
      const at = Number(new URL(url).searchParams.get("jobOffset"));
      const none = `<article class="article article--result"> No jobs </article>`;
      return { body: `SearchJobs ${at === 0 ? row(1, "Consultant in Finance &amp; Transformation") + Array.from({ length: 9 }, (_, i) => row(20 + i, "Tax Accountant")).join("") : none}` };
    },
  });
  const r = await READERS.avature({ name: "Deloitte", host: "apply.deloittece.com", path: "/en_US/careers", query: "a=1" }, http);
  assert.equal(r.jobs.length, 10);
  assert.equal(r.complete, true, "the empty last page is not a page of jobs");
  assert.equal(r.jobs[0].title, "Consultant in Finance & Transformation");
  assert.equal(r.jobs[0].posted_at.slice(0, 10), "2026-12-08");
  assert.equal(calls.filter((c) => c.url.includes("/feed/")).length, 1, "only roles that fit are looked up");
});

test("eRecruiter: a job in several cities is one role, in Warsaw", async () => {
  const row = (o, job, title, city) => `<tr jobOfferId='1' offerId='${o}' externalJobOfferId='${job}' externalJobOfferRegionId='9${o}' comId='37' skkResult='offer' ><td class='skk_positionName'>${title}</td><td>${city}</td></tr>`;
  const wrap = (html) => ({ body: `(${JSON.stringify({ htm: html })})` });
  const { http } = fakeNet({
    "https://skk.erecruiter.pl/*": (url) => (url.includes("pn=2")
      ? wrap(row(3, 8, "Consultant &amp; PMO", "Gdańsk"))
      : wrap(`<table class='skk_offers_tb'>${row(1, 7, "Consultant", "Kraków")}${row(2, 7, "Consultant", "Warszawa")}<tr tp='2' tr='3' pn='1' ps='2'></tr></table>`)),
  });
  const r = await READERS.erecruiter({ name: "KPMG", cfg: "abc" }, http);
  assert.deepEqual(r.jobs.map((j) => [j.title, j.location]), [["Consultant", "Kraków | Warszawa | Poland"], ["Consultant & PMO", "Gdańsk | Poland"]]);
  assert.match(r.jobs[0].url, /oid=2&/);
  assert.equal(r.urls.length, 3);
  assert.equal(r.complete, true);
});
