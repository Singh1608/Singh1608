// One reader per hiring platform: board in, postings out.
//
//   reader(board, http) -> { jobs: [{ title, company, url, location, description, posted_at }], complete }
//
// `complete` says whether the whole board was read. It matters: a role missing
// from a complete list has probably closed; a role missing from a partial one
// means nothing. Readers throw FetchProblem when the board cannot be read. They
// never return an empty list to hide a failure.

import { excludedByTitle, matchesLocation, matchesRole } from "../filters.js";
import { FetchProblem } from "../http.js";
import { decode, isoDate, joinLoc, oneLine, plainText } from "../text.js";

const POLAND_CC = "pl";

function expect(ok, url, detail) {
  if (!ok) throw new FetchProblem("bad_data", { url, detail });
}

async function greenhouse({ name, slug }, http) {
  const url = `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`;
  const d = await http.json(url);
  expect(Array.isArray(d?.jobs), url, "no jobs array");
  return {
    complete: true,
    jobs: d.jobs.map((j) => ({
      title: j.title, company: name, url: j.absolute_url,
      location: joinLoc(j.location?.name, (j.offices || []).map((o) => o.name)),
      description: plainText(j.content),
      posted_at: isoDate(j.first_published || j.updated_at),
    })),
  };
}

async function lever({ name, slug, eu }, http) {
  const url = `https://api.${eu ? "eu." : ""}lever.co/v0/postings/${slug}?mode=json`;
  const d = await http.json(url);
  expect(Array.isArray(d), url, "not a list");
  return {
    complete: true,
    jobs: d.map((j) => ({
      title: j.text, company: name, url: j.hostedUrl,
      location: joinLoc(j.categories?.location, j.categories?.allLocations, j.country === "PL" ? "Poland" : ""),
      description: [j.descriptionPlain, ...(j.lists || []).map((l) => `${l.text}\n${plainText(l.content)}`), j.additionalPlain].filter(Boolean).join("\n"),
      posted_at: isoDate(j.createdAt),
    })),
  };
}

async function ashby({ name, slug }, http) {
  const url = `https://api.ashbyhq.com/posting-api/job-board/${slug}?includeCompensation=true`;
  const d = await http.json(url);
  expect(Array.isArray(d?.jobs), url, "no jobs array");
  return {
    complete: true,
    jobs: d.jobs.map((j) => ({
      title: j.title, company: name, url: j.jobUrl,
      location: joinLoc(j.location, (j.secondaryLocations || []).map((l) => l.location), j.address?.postalAddress?.addressCountry),
      description: j.descriptionPlain || plainText(j.descriptionHtml),
      posted_at: isoDate(j.publishedAt),
    })),
  };
}

// The old reader took the first 100 postings worldwide and stopped, so any
// Polish role past the first page was never seen. This one asks for Poland only
// and reads every page.
async function smartrecruiters({ name, slug }, http) {
  const jobs = [];
  let total = Infinity;
  for (let offset = 0; offset < total && offset < 1000; offset += 100) {
    const url = `https://api.smartrecruiters.com/v1/companies/${slug}/postings?country=${POLAND_CC}&limit=100&offset=${offset}`;
    const d = await http.json(url);
    expect(Array.isArray(d?.content), url, "no content array");
    total = d.totalFound ?? d.content.length;
    for (const j of d.content) {
      jobs.push({
        title: j.name, company: name,
        url: `https://jobs.smartrecruiters.com/${j.company?.identifier || slug}/${j.id}`,
        location: joinLoc(j.location?.fullLocation, j.location?.city, String(j.location?.country).toLowerCase() === POLAND_CC ? "Poland" : j.location?.country),
        description: "", posted_at: isoDate(j.releasedDate),
      });
    }
    if (!d.content.length) break;
  }
  return { jobs, complete: jobs.length >= total };
}

// Workday says "Posted 30+ Days Ago". That is a floor, not a date; the posting's
// own page gives the real one, and overrides this when it is read.
export function relativeDate(text, now = Date.now()) {
  const t = String(text || "").toLowerCase();
  // "30+ days ago" can be a year. Unknown, until the posting itself says.
  if (/\d\+\s*day/.test(t)) return null;
  const n = t.includes("today") ? 0 : t.includes("yesterday") ? 1 : Number((t.match(/(\d+)\s*day/) || [])[1]);
  return Number.isFinite(n) ? new Date(now - n * 86_400_000).toISOString() : null;
}

const WORKDAY_PAGES = 15;
async function workday({ name, host, tenant, site, recruiting }, http) {
  const api = `https://${host}/wday/cxs/${tenant}/${site}/jobs`;
  const base = recruiting ? `https://${host}/recruiting/${tenant}/${site}` : `https://${host}/${site}`;
  const jobs = [];
  let total = 0;
  for (let page = 0; page < WORKDAY_PAGES; page++) {
    const d = await http.json(api, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ limit: 20, offset: page * 20, searchText: "Poland", appliedFacets: {} }),
    });
    expect(Array.isArray(d?.jobPostings), api, "no jobPostings array");
    // Later pages report a total of 0 on some tenants, so keep the first.
    if (page === 0) total = d.total ?? 0;
    for (const j of d.jobPostings) {
      if (!j.externalPath) continue;
      const place = decodeURIComponent(j.externalPath.split("/")[2] || "").replace(/-+/g, " ").trim();
      jobs.push({
        title: j.title, company: name, url: `${base}${j.externalPath}`,
        // The city is in the path. locationsText often just says "3 Locations".
        location: joinLoc(place, /^\d+ locations?$/i.test(j.locationsText || "") ? "" : j.locationsText),
        description: "", posted_at: relativeDate(j.postedOn),
      });
    }
    if (d.jobPostings.length < 20) return { jobs, complete: true };
  }
  return { jobs, complete: jobs.length >= total };
}

async function recruitee({ name, slug }, http) {
  const url = `https://${slug}.recruitee.com/api/offers/`;
  const d = await http.json(url);
  expect(Array.isArray(d?.offers), url, "no offers array");
  return {
    complete: true,
    jobs: d.offers.map((j) => ({
      title: j.title, company: name, url: j.careers_url || `https://${slug}.recruitee.com/o/${j.slug}`,
      location: joinLoc(j.location, j.city, j.country, (j.locations || []).map((l) => [l.city, l.country].filter(Boolean).join(", "))),
      description: `${plainText(j.description)}\n${plainText(j.requirements)}`.trim(),
      posted_at: isoDate(j.published_at || j.created_at),
    })),
  };
}

const xmlTag = (body, t) => decode((body.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)) || [])[1] || "").trim();
const xmlAll = (body, t) => [...body.matchAll(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`, "g"))].map((m) => decode(m[1]).trim());

async function personio({ name, slug, tld = "de" }, http) {
  const url = `https://${slug}.jobs.personio.${tld}/xml?language=en`;
  const xml = await http.text(url);
  expect(/<workzag-jobs|<position>/.test(xml), url, "not a Personio feed");
  return {
    complete: true,
    jobs: xmlAll(xml, "position").filter((b) => xmlTag(b, "id")).map((b) => ({
      title: xmlTag(b, "name"), company: name,
      url: `https://${slug}.jobs.personio.${tld}/job/${xmlTag(b, "id")}?language=en`,
      location: joinLoc(xmlAll(b, "office")),
      description: plainText(xmlTag(b, "jobDescriptions")),
      posted_at: isoDate(xmlTag(b, "createdAt")),
    })),
  };
}

async function workable({ name, slug }, http) {
  const url = `https://apply.workable.com/api/v1/widget/accounts/${slug}`;
  const d = await http.json(url);
  expect(Array.isArray(d?.jobs), url, "no jobs array");
  return {
    complete: true,
    jobs: d.jobs.map((j) => ({
      title: j.title, company: name,
      url: j.url || j.application_url || `https://apply.workable.com/${slug}/j/${j.shortcode}/`,
      location: joinLoc(j.city, j.state, j.country, (j.locations || []).map((l) => [l.city, l.region, l.country].filter(Boolean).join(", "))),
      description: "", posted_at: isoDate(j.published_on || j.created_at),
    })),
  };
}

// The feed stops at 100 items, and two boards sat at exactly 100 every night.
// Ask for the next page; if the site ignores the offset it sends the same items
// again, and the list is reported as partial.
async function teamtailor({ name, slug, host }, http) {
  const base = host ? `https://${host}` : `https://${slug}.teamtailor.com`;
  const seen = new Map();
  for (let offset = 0; offset < 500; offset += 100) {
    const url = `${base}/jobs.rss${offset ? `?offset=${offset}` : ""}`;
    const xml = await http.text(url);
    expect(/<rss|<channel/i.test(xml), url, "not an RSS feed");
    const before = seen.size;
    const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]);
    for (const b of items) {
      const link = xmlTag(b, "link");
      if (!link || seen.has(link)) continue;
      seen.set(link, {
        title: xmlTag(b, "title"), company: name, url: link,
        location: joinLoc(xmlAll(b, "tt:city"), xmlAll(b, "tt:country"), xmlTag(b, "tt:remote-status")),
        description: plainText(xmlTag(b, "description")),
        posted_at: isoDate(xmlTag(b, "pubDate")),
      });
    }
    if (items.length < 100) return { jobs: [...seen.values()], complete: true };
    if (seen.size === before) break;
  }
  return { jobs: [...seen.values()], complete: false };
}

async function traffit({ name, slug }, http) {
  const url = `https://${slug}.traffit.com/public/job_posts/published`;
  const seen = new Map();
  let complete = false;
  for (let page = 1; page <= 6; page++) {
    const d = await http.json(url, { headers: { "x-request-page-size": "100", "x-request-current-page": String(page) } });
    expect(Array.isArray(d), url, "not a list");
    const before = seen.size;
    for (const j of d) {
      const values = Object.fromEntries((j.advert?.values || []).map((v) => [v.field_id, v.value]));
      let geo = values.geolocation;
      if (typeof geo === "string") { try { geo = JSON.parse(geo); } catch { /* plain text */ } }
      const where = geo && typeof geo === "object" ? [geo.locality, geo.region1, geo.country].filter(Boolean).join(", ") : geo;
      const link = j.url || `https://${slug}.traffit.com/public/an/${j.id}`;
      if (seen.has(link)) continue;
      seen.set(link, {
        title: j.advert?.name || "", company: name, url: link,
        location: joinLoc(where, j.options?.job_location, values.remote ? "remote" : ""),
        description: ["description", "requirements", "responsibilities", "benefits"].map((k) => plainText(values[k])).filter(Boolean).join("\n"),
        posted_at: isoDate(j.valid_start ? `${String(j.valid_start).replace(" ", "T")}Z` : null),
      });
    }
    if (d.length < 100) { complete = true; break; }
    if (seen.size === before) break;
  }
  return { jobs: [...seen.values()], complete };
}

async function bamboohr({ name, slug }, http) {
  const url = `https://${slug}.bamboohr.com/careers/list`;
  const d = await http.json(url);
  expect(Array.isArray(d?.result), url, "no result array");
  return {
    complete: true,
    jobs: d.result.map((j) => ({
      title: j.jobOpeningName, company: name, url: `https://${slug}.bamboohr.com/careers/${j.id}`,
      location: joinLoc(j.location?.city, j.location?.state, j.location?.country, j.atsLocation?.city, j.atsLocation?.country, j.isRemote ? "remote" : ""),
      description: "", posted_at: null,
    })),
  };
}

async function breezy({ name, slug }, http) {
  const url = `https://${slug}.breezy.hr/json`;
  const d = await http.json(url);
  expect(Array.isArray(d), url, "not a list");
  return {
    complete: true,
    jobs: d.map((j) => ({
      title: j.name, company: name, url: j.url,
      location: joinLoc(j.location?.name, j.location?.city, j.location?.country?.name, j.location?.is_remote ? "remote" : ""),
      description: "", posted_at: isoDate(j.published_date),
    })),
  };
}

async function pinpoint({ name, slug }, http) {
  const url = `https://${slug}.pinpointhq.com/postings.json`;
  const d = await http.json(url);
  expect(Array.isArray(d?.data), url, "no data array");
  return {
    complete: true,
    jobs: d.data.map((j) => ({
      title: j.title, company: name, url: j.url,
      location: joinLoc(j.location?.name, j.location?.city, j.location?.province, j.workplace_type),
      description: plainText(j.description), posted_at: null,
    })),
  };
}

async function oracle({ name, host, site }, http) {
  const jobs = [];
  let total = 0;
  for (let page = 0; page < 12; page++) {
    const offset = jobs.length; // some sites return fewer than the 100 asked for
    const finder = `findReqs;siteNumber=${site},limit=100,offset=${offset},sortBy=POSTING_DATES_DESC,keyword=Poland`;
    const url = `https://${host}/hcmRestApi/resources/latest/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList.secondaryLocations&finder=${encodeURIComponent(finder)}`;
    const d = await http.json(url);
    expect(Array.isArray(d?.items), url, "no items array");
    const list = d.items[0]?.requisitionList || [];
    if (!offset) total = d.items[0]?.TotalJobsCount ?? 0;
    for (const j of list) {
      jobs.push({
        title: j.Title, company: name, url: `https://${host}/hcmUI/CandidateExperience/en/sites/${site}/job/${j.Id}`,
        location: joinLoc(j.PrimaryLocation, j.PrimaryLocationCountry === "PL" ? "Poland" : j.PrimaryLocationCountry, (j.secondaryLocations || []).map((l) => l.Name)),
        description: oneLine(j.ShortDescriptionStr), posted_at: isoDate(j.PostedDate),
      });
    }
    if (!list.length || jobs.length >= total) break;
  }
  return { jobs, complete: jobs.length >= total };
}

async function phenom({ name, host, base, lang = "en_global", site = "global" }, http) {
  const jobs = [];
  let total = 0;
  for (let page = 0; page < 12; page++) {
    const from = jobs.length;
    const url = `https://${host}/widgets`;
    const d = await http.json(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        lang, deviceType: "desktop", country: site, pageName: "search-results", ddoKey: "refineSearch",
        sortBy: "", subsearch: "", from, jobs: true, counts: false, all_fields: ["country"], size: 100,
        clearAll: false, jdsource: "facets", isSliderEnable: false, pageId: "page11", siteType: "external",
        keywords: "", global: true, selected_fields: { country: ["Poland"] },
      }),
    });
    const list = d?.refineSearch?.data?.jobs;
    expect(Array.isArray(list), url, "no search results in the response");
    total = d.refineSearch.totalHits ?? total;
    for (const j of list) {
      jobs.push({
        title: j.title, company: name, url: `${base || `https://${host}`}/job/${encodeURIComponent(j.jobId)}`,
        location: joinLoc(j.cityStateCountry || [j.city, j.country].filter(Boolean).join(", "), j.multi_location || []),
        description: oneLine(j.descriptionTeaser), posted_at: isoDate(j.postedDate || j.dateCreated),
      });
    }
    if (!list.length || jobs.length >= total) break;
  }
  return { jobs, complete: jobs.length >= total };
}

function usDate(s) {
  const m = String(s || "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? new Date(Date.UTC(+m[3], +m[1] - 1, +m[2])).toISOString() : null;
}

// The career page carries a short-lived token for its own search, read fresh.
async function cornerstone({ name, slug, site }, http) {
  const home = `https://${slug}.csod.com/ux/ats/careersite/${site}/home?c=${slug}`;
  const page = await http.text(home);
  const token = (page.match(/"token":"([^"]+)"/) || [])[1];
  const cloud = (page.match(/"cloud":"([^"]+)"/) || [])[1];
  expect(token && cloud, home, "no search token on the page");
  const jobs = [];
  for (let pageNumber = 1; pageNumber <= 8; pageNumber++) {
    const url = `${cloud.replace(/\/$/, "")}/rec-job-search/external/jobs`;
    const d = await http.json(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({
        careerSiteId: Number(site), careerSitePageId: Number(site), pageNumber, pageSize: 100, cultureId: 1,
        searchText: "", cultureName: "en-US", states: [], countryCodes: [], cities: [], placeID: "", radius: null,
        postingsWithinDays: null, customFieldCheckboxKeys: [], customFieldDropdowns: [], customFieldRadios: [],
      }),
    });
    const list = d?.data?.requisitions;
    expect(Array.isArray(list), url, "no requisitions array");
    for (const j of list) {
      const locs = j.locations || [];
      jobs.push({
        title: j.displayJobTitle, company: name,
        url: `https://${slug}.csod.com/ux/ats/careersite/${site}/home/requisition/${j.requisitionId}?c=${slug}`,
        location: joinLoc(locs.map((l) => [l.city, l.country].filter(Boolean).join(", ")), locs.some((l) => l.country === "PL") ? "Poland" : ""),
        description: plainText(j.externalDescription), posted_at: usDate(j.postingEffectiveDate),
      });
    }
    if (list.length < 100) return { jobs, complete: true };
  }
  return { jobs, complete: false };
}

// Server-rendered search results, 25 a page, filtered to Poland by the site.
// `path` covers sites that live under a brand folder (careers.ey.com/ey/).
// EY shows no dates. SuccessFactors numbers jobs in one series for all employers
// on a data centre, and other employers' dates put number 1450773633 on 23 October
// 2026. A lower number was issued before then, which is all the 60-day rule needs.
// Later undated jobs count from the day they are first found.
export function issuedBy(url) {
  const id = Number((String(url).match(/\/(\d{9,11})\/?$/) || [])[1]);
  return id % 100 === 33 && id < 1450773633 ? "2026-10-23T00:00:00.000Z" : null;
}

async function successfactors({ name, host, path = "" }, http) {
  const seen = new Map();
  for (let p = 0; p < 20; p++) {
    const url = `https://${host}${path}/search/?q=&locationsearch=Poland&startrow=${p * 25}`;
    const html = await http.text(url);
    const rows = html.split(/class="data-row/).slice(1);
    if (!p) expect(rows.length || /searchresults|job-?search|jobTitle|no results|0 results/i.test(html), url, "not a search results page");
    const before = seen.size;
    for (const row of rows) {
      const a = row.match(/class="jobTitle-link[^"]*"\s+href="([^"]+)"[^>]*>([^<]+)</);
      if (!a) continue;
      const link = new URL(a[1].replace(/&amp;/g, "&"), `https://${host}`).href;
      if (seen.has(link)) continue;
      const cell = (c) => oneLine((row.match(new RegExp(`class="${c}"[^>]*>([\\s\\S]*?)</span>`)) || [])[1]);
      seen.set(link, {
        title: decode(a[2]).trim(), company: name, url: link,
        // The search is already limited to Poland; the path names the city.
        location: joinLoc(cell("jobLocation") || cityFromPath(link), "Poland"),
        description: "", posted_at: isoDate(cell("jobDate")) || issuedBy(link),
      });
    }
    if (rows.length < 25) return { jobs: [...seen.values()], complete: true };
    if (seen.size === before) break;
  }
  return { jobs: [...seen.values()], complete: false };
}
function cityFromPath(link) {
  return decodeURIComponent(new URL(link).pathname.split("/job/")[1]?.split("-")[0] || "");
}

async function jobvite({ name, slug }, http) {
  const url = `https://jobs.jobvite.com/${slug}/jobs`;
  const html = await http.text(url);
  expect(/jv-/.test(html), url, "not a Jobvite page");
  const jobs = [];
  for (const row of html.split(/<tr\b/).slice(1)) {
    const a = row.match(/href="(\/[^"]*\/job\/[A-Za-z0-9]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!a) continue;
    jobs.push({
      title: oneLine(a[2]), company: name, url: `https://jobs.jobvite.com${a[1]}`,
      location: oneLine((row.match(/jv-job-list-location[^>]*>([\s\S]*?)<\/td>/) || [])[1]),
      description: "", posted_at: null,
    });
  }
  return { jobs, complete: true };
}

// Bending Spoons' own site. One page carries every posting in full. No dates.
async function bendingspoons({ name, host }, http) {
  const url = `https://${host}/`;
  const html = await http.text(url);
  let list;
  try { list = JSON.parse(html.match(/id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)[1]).props.pageProps.list; } catch { /* reported below */ }
  expect(Array.isArray(list), url, "no list of jobs on the page");
  const section = (title, items) => (items?.length ? `${title}\n${items.map((x) => (typeof x === "string" ? plainText(x) : `${x.title}: ${plainText(x.description)}`)).join("\n")}` : "");
  return {
    complete: true,
    jobs: list.filter((j) => j.status === "active" && !j.isEvent).map((j) => ({
      title: String(j.jobTitle || "").trim(), company: name, url: `https://${host}/positions/${j.id}`,
      location: joinLoc((j.officeLocations || []).map((o) => o.title)),
      description: [plainText(j.highLevelDescription), section("Responsibilities", j.responsibilities), section("Requirements", j.requirements), section("What we offer", j.sellingPoints)].filter(Boolean).join("\n"),
      posted_at: null,
    })),
  };
}

// Deel publishes each employer's open jobs as a plain list for automated
// readers, llms.txt. The text and date are on the posting's own page.
async function deel({ name, slug }, http) {
  const url = `https://jobs.deel.com/${slug}/llms.txt`;
  const text = await http.text(url);
  expect(/^## Open jobs/m.test(text), url, "not a Deel job list");
  const jobs = [];
  for (const m of text.matchAll(/^- \[(.+)\]\((https:\/\/jobs\.deel\.com\/[^)\s]+)\):\s*([^\n]*)/gm)) {
    jobs.push({ title: decode(m[1]).trim(), company: name, url: m[2], location: m[3].split(" · ")[0].trim(), description: "", posted_at: null });
  }
  return { jobs, complete: true };
}

// Avature, ten a page, filtered by the site itself (`query`). The list has no
// dates, so a role that fits is looked up in the site's own feed by its number.
async function avature({ name, host, path, query }, http) {
  const base = `https://${host}${path}/SearchJobs`;
  const seen = new Map();
  let complete = false;
  for (let page = 0; page < 60; page++) {
    const url = `${base}/?${query}&jobRecordsPerPage=10&jobOffset=${page * 10}`;
    const html = await http.text(url);
    const rows = html.split(/<article class="article article--result/).slice(1).filter((r) => r.includes("/JobDetail/"));
    if (!page) expect(rows.length || /SearchJobs/.test(html), url, "not a search results page");
    const before = seen.size;
    for (const row of rows) {
      const a = row.match(/href="([^"]+\/JobDetail\/[^"]*?\/(\d+))"[^>]*>([\s\S]*?)<\/a>/);
      if (!a || seen.has(a[2])) continue;
      const sub = row.match(/__subtitle[^>]*>\s*<span[^>]*>([\s\S]*?)<\/span>/);
      seen.set(a[2], { title: oneLine(a[3]), company: name, url: a[1], location: oneLine(sub?.[1]), description: "", posted_at: null });
    }
    if (rows.length < 10) { complete = true; break; }
    if (seen.size === before) break;
  }
  await Promise.all([...seen].map(async ([id, job]) => {
    if (!matchesLocation(job.location) || !matchesRole(job.title, name) || excludedByTitle(job.title)) return;
    try {
      const xml = await http.text(`${base}/${id}/feed/`);
      const item = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].find((m) => xmlTag(m[1], "link").endsWith(`/${id}`));
      job.posted_at = item ? isoDate(xmlTag(item[1], "pubDate")) : null;
    } catch { /* no date: it counts from the day it was found */ }
  }));
  return { jobs: [...seen.values()], complete };
}

// eRecruiter, the job list many Polish employers embed in their own page. `cfg`
// is that list's number. A job in five cities is five offers: one is kept, in
// Warsaw where there is one, and `urls` holds them all. No dates.
async function erecruiter({ name, cfg }, http) {
  const jobs = new Map(), urls = new Set();
  let pages = 1, total = 0;
  for (let page = 1; page <= pages && page <= 40; page++) {
    const url = `https://skk.erecruiter.pl/GetHtml.ashx?cfg=${cfg}&${page === 1 ? "filters=all&grid=all" : `grid=rows&pn=${page}`}`;
    const raw = await http.text(url);
    let html = "";
    try { html = JSON.parse(raw.trim().replace(/^\(/, "").replace(/\);?$/, "")).htm; } catch { /* reported below */ }
    if (page === 1) expect(/skk_offers_tb/.test(html), url, "not an eRecruiter job list");
    const count = html.match(/<tr[^>]*\btp='(\d+)'[^>]*\btr='(\d+)'/);
    if (count) { pages = Number(count[1]); total = Number(count[2]); }
    for (const row of html.split(/<tr /).slice(1)) {
      const at = (k) => (row.match(new RegExp(`\\b${k}='([^']*)'`, "i")) || [])[1] || "";
      const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => oneLine(m[1]));
      if (at("skkResult") !== "offer" || !cells[0]) continue;
      const link = `https://skk.erecruiter.pl/Offer.aspx?oid=${at("offerId")}&cfg=${cfg}&ejoId=${at("externalJobOfferId")}&ejorId=${at("externalJobOfferRegionId")}&comId=${at("comId")}`;
      if (urls.has(link)) continue;
      urls.add(link);
      const key = `${at("externalJobOfferId")}|${cells[0]}`, first = jobs.get(key);
      const city = cells.slice(1).filter(Boolean).join(", ");
      if (!first) jobs.set(key, { title: cells[0], company: name, url: link, location: joinLoc(city, "Poland"), description: "", posted_at: null });
      else {
        if (/warszawa|warsaw/i.test(city) && !/warszawa|warsaw/i.test(first.location)) first.url = link;
        first.location = joinLoc(first.location.split(" | ").filter((x) => x !== "Poland"), city, "Poland");
      }
    }
  }
  return { jobs: [...jobs.values()], urls: [...urls], complete: urls.size >= total };
}

export const READERS = {
  greenhouse, lever, ashby, smartrecruiters, workday, recruitee, personio, workable, teamtailor,
  traffit, bamboohr, breezy, pinpoint, oracle, phenom, cornerstone, successfactors, jobvite,
  bendingspoons, deel, avature, erecruiter,
};
