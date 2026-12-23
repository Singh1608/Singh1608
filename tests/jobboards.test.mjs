import test from "node:test";
import assert from "node:assert/strict";
import { applyLink, companyKey, contractLabel, JOB_BOARD_READERS, JOB_BOARDS, jobBoardOf, pickOnePerRole, roleKey } from "../src/jobboards.js";
import { discover } from "../src/discover.js";
import { classifyLink } from "../src/scoring/fit.js";
import { hideDuplicates, scrape } from "../src/scrape.js";
import { loadJobs } from "../src/store.js";
import { fakeNet, posting, testDb } from "./helpers.mjs";

const JJ = JOB_BOARDS.find((b) => b.name === "Just Join IT");
const J = "https://justjoin.it/job-offer/";
const xml = (...urls) => `<?xml version="1.0"?><urlset>${urls.map((u) => `<url><loc>${u}</loc></url>`).join("")}</urlset>`;
const page = (title, company, city, extra = "") => `<html><script type="application/ld+json">${JSON.stringify({ "@type": "JobPosting", title, description: posting(), datePosted: "2026-12-20T10:00:00Z", hiringOrganization: { name: company }, jobLocation: { address: { addressCountry: "PL", addressLocality: city } } })}</script>${extra}</html>`;
const list = (...slugs) => ({
  "https://justjoin.it/sitemaps/active-jobs.xml": xml("https://justjoin.it/sitemaps/active-jobs/part0.xml"),
  "https://justjoin.it/sitemaps/active-jobs/part0.xml": xml(...slugs.map((s) => J + s)),
});

test("one link per role: the stored one, else Warsaw", () => {
  const a = `${J}epam-systems-senior-business-analyst-krakow-analytics-3c3d9dc1`, b = `${J}epam-systems-senior-business-analyst-warszawa-analytics-fc7587f1`;
  assert.equal(roleKey(a), roleKey(b));
  assert.deepEqual(pickOnePerRole([a, b]), [b]);
  assert.deepEqual(pickOnePerRole([a, b], new Set([a])), [a]);
});

test("a job board: reads the full list, opens only new fitting roles", async () => {
  const BA = "capgemini-business-analyst-warszawa-analytics", OLD = "scalo-business-analyst-lodz-analytics";
  const { http, calls } = fakeNet({ ...list(BA, OLD, "x-java-developer-warszawa-java"), [J + BA]: page("Business Analyst", "Capgemini Polska", "Warszawa", '<script>self.x("{\\"applyUrl\\":\\"https://careers.capgemini.com/job/1?a=1\\u0026b=2\\"}")</script>') });
  const r = await JOB_BOARD_READERS.sitemap(JJ, http, { known: new Set([J + OLD]) });
  assert.equal(r.urls.length, 3);
  assert.equal(r.complete, true);
  assert.equal(r.jobs.length, 1);
  assert.equal(r.jobs[0].location, "Warszawa | Poland");
  assert.equal(r.jobs[0].meta.apply_url, "https://careers.capgemini.com/job/1?a=1&b=2");
  assert.ok(!calls.some((c) => c.url === J + OLD), "a stored role's page is not opened again");
});

test("an empty or unreadable list is a failure, not an empty night", async () => {
  await assert.rejects(JOB_BOARD_READERS.sitemap(JJ, fakeNet({ "https://justjoin.it/sitemaps/active-jobs.xml": "<html></html>" }).http), /empty/);
});

test("links to the boards read here are usable, other aggregators are not", () => {
  assert.equal(classifyLink(`${J}x`, "Scalo").ok, true);
  assert.equal(classifyLink("https://rocketjobs.pl/oferta-pracy/x", "Scalo").ok, true, "rocketjobs.pl also contains jobs.pl");
  assert.equal(classifyLink("https://www.pracuj.pl/praca/x", "Scalo").ok, false);
  assert.equal(jobBoardOf("https://www.michaelpage.pl/en/job-detail/x"), "Michael Page");
  assert.equal(applyLink('"applyUrl":"https://justjoin.it/job-offer/x"'), null);
});

test("one employer under several names", () => {
  for (const n of ["Capco", "Capco Poland", "CAPCO POLAND Sp. z o.o."]) assert.equal(companyKey(n), "capco");
  assert.equal(companyKey("Citigroup"), companyKey("Citi"));
  assert.equal(companyKey("Answear.com S.A."), "answearcom");
  assert.notEqual(companyKey("Bank Millennium"), companyKey("mBank"));
});

test("the employer's own listing wins over a job board's", () => {
  const own = { id: "o", company: "Capco", title: "Business Analyst (Banking) (f/m/x)", url: "https://job-boards.greenhouse.io/capco/jobs/1", state: "open", first_seen: "2026-12-22" };
  const copy = { id: "c", company: "Capco Poland", title: "Business Analyst – Banking", url: `${J}capco`, state: "open", first_seen: "2026-12-01" };
  const byLink = { id: "l", company: "CAPCO", title: "BA, Banking", url: `${J}capco-2`, state: "open", first_seen: "2026-12-01", meta: { apply_url: "https://job-boards.greenhouse.io/capco/jobs/1?gh_src=x" } };
  const sibling = { id: "s", company: "Capco", title: "Business Analyst (Payments)", url: `${J}capco-3`, state: "open", first_seen: "2026-12-01" };
  const other = { id: "z", company: "Scalo", title: "Business Analyst", url: `${J}scalo`, state: "open", first_seen: "2026-12-01" };
  assert.equal(hideDuplicates([copy, byLink, own, other, sibling]), 2);
  assert.match(copy.gated_reason, /Capco directly/);
  assert.ok(byLink.gated_reason);
  assert.ok(!own.gated_reason && !other.gated_reason && !sibling.gated_reason);
});

test("job board roles through two nights: found, still listed, gone", async () => {
  const db = await testDb();
  const BA = "scalo-business-analyst-warszawa-analytics";
  const run = (routes, d) => scrape({ db, http: fakeNet(routes).http, boards: [JJ], now: () => new Date(`2026-12-${d}T01:00:00Z`) });
  const s = await run({ ...list(BA), [J + BA]: page("Business Analyst", "Scalo", "Warszawa") }, 23);
  assert.deepEqual(s.added, ["Scalo: Business Analyst"]);
  await run(list(BA), 24);
  let [j] = await loadJobs(db);
  assert.equal(j.state, "open");
  assert.equal(j.state_source, "Just Join IT");
  const gone = { ...list("someone-else-java-developer-krakow-java"), [J + BA]: page("Business Analyst", "Scalo", "Warszawa") };
  await run(gone, 25); await run(gone, 26);
  [j] = await loadJobs(db);
  assert.equal(j.state, "closed");
  assert.match(j.state_reason, /Just Join IT/);
  await db.close();
});

test("discover: the rules and score without a database", async () => {
  const good = "deloitte-finance-transformation-consultant-warszawa-consulting", closed = "netguru-business-analyst-warszawa-analytics";
  const only = page("Business Analyst", "Netguru", "Warszawa").replace("Requirements:", "Candidates must be based in Poland. Requirements:");
  const { http } = fakeNet({ ...list(good, closed), [J + good]: page("Finance Transformation Consultant", "Deloitte", "Warszawa"), [J + closed]: only });
  const at = Date.parse("2026-12-21T00:00:00Z");
  const r = await discover({ boards: [JJ], http, now: at, min: 0 });
  assert.deepEqual(r.roles.map((x) => x.company), ["Deloitte"]);
  assert.equal(r.poland_only[0].says, "Candidates must be based in Poland.");
  const later = await discover({ boards: [JJ], http, now: at + 9 * 86_400_000, days: 1, min: 0 });
  assert.equal(later.roles.length, 0);
  assert.equal(later.counts.older, 2);
  const muchLater = await discover({ boards: [JJ], http, now: at + 90 * 86_400_000, min: 0 });
  assert.equal(muchLater.roles.length, 0);
  assert.equal(muchLater.counts.too_old, 2);
});

test("the contract label comes from the listing, not from similar jobs", () => {
  const similar = '<span class="oc-contract-full">B2B</span>';
  assert.equal(contractLabel(`<div class="x">UoP, B2B</div>${similar}`), "UoP, B2B");
  assert.equal(contractLabel(`<div class="x">Permanent</div>${similar}`), "Permanent");
  assert.equal(contractLabel(`<div class="x">Any</div>${similar}`), null);
});
