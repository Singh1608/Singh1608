// Job boards: sites that list many employers' roles.
//
// The first build read only employers' own sites, 170 of them. Every firm not on
// that list was invisible, and the Workday employers mostly refuse this scraper.
// Just Join IT and Rocket Jobs alone list about 24,000 live jobs in Poland.
//
// Which boards, and how, as checked on 23 December 2026:
//   used      Just Join IT, Rocket Jobs, SOLID.Jobs (each publishes a list of
//             all its live jobs for robots), No Fluff Jobs (its category pages),
//             Himalayas (public API), Michael Page (its search pages)
//   left out  Pracuj.pl, theProtocol, eFinancialCareers: a bot check answers
//             instead of the page. LinkedIn and Indeed forbid it.
//             EURES: 795 Poland listings read, 1 fitted.
//
// Only paths each site's robots.txt allows are read, under the honest user agent.
//
//   reader(board, http, { known, maxNew }) -> { jobs, urls, complete }
//
// `urls` is every live posting on the board; `jobs` only those opened tonight.
// Each posting is one page, so pages already stored are not fetched again.

import { matchesRole, excludedByTitle, requiresOtherLanguage } from "./filters.js";
import { FetchProblem } from "./http.js";
import { jobPostingData } from "./platforms/posting.js";
import { decode, isoDate, joinLoc, oneLine, plainText } from "./text.js";

export const JOB_BOARDS = [
  { name: "Just Join IT", platform: "sitemap", tier: "core", jobboard: true, host: "justjoin.it", list: "https://justjoin.it/sitemaps/active-jobs.xml", path: "/job-offer/" },
  { name: "Rocket Jobs", platform: "sitemap", tier: "core", jobboard: true, host: "rocketjobs.pl", list: "https://rocketjobs.pl/sitemaps/active-jobs.xml", path: "/oferta-pracy/" },
  { name: "SOLID.Jobs", platform: "sitemap", tier: "core", jobboard: true, host: "solid.jobs", list: "https://solid.jobs/sitemap-offers.xml", path: "/offer/" },
  { name: "No Fluff Jobs", platform: "nofluff", tier: "core", jobboard: true, host: "nofluffjobs.com" },
  { name: "Himalayas", platform: "himalayas", tier: "core", jobboard: true, host: "himalayas.app" },
  { name: "Michael Page", platform: "michaelpage", tier: "core", jobboard: true, host: "michaelpage.pl" },
];
const HOSTS = new Map(JOB_BOARDS.map((b) => [b.host, b.name]));

export function jobBoardOf(url) {
  try { return HOSTS.get(new URL(url).hostname.toLowerCase().replace(/^www\./, "")) || null; } catch { return null; }
}

const MAX_NEW = 400;
// A link names the employer, the title, the city and then a category ("-data").
const beforeCity = (t) => t.replace(new RegExp(` (?:${CITY})\\b.*$`), "");
const fits = (title, company = title) => matchesRole(company === title ? beforeCity(title) : title, company) && !excludedByTitle(title) && !requiresOtherLanguage(title);

// --- one role, many links ------------------------------------------------------
// These boards list a role once per city, each under its own link.
const CITY = "warszawa|krakow|wroclaw|gdansk|gdynia|sopot|poznan|lodz|katowice|gliwice|lublin|szczecin|bydgoszcz|rzeszow|bialystok|torun|kielce|radom|olsztyn|opole|bielsko-biala|czestochowa|zielona-gora|remote|mazowieckie|lodzkie|malopolskie|dolnoslaskie|pomorskie|slaskie|wielkopolskie";
const slugOf = (url) => { try { return decodeURIComponent(new URL(url).pathname.split("/").filter(Boolean).pop() || "").toLowerCase(); } catch { return ""; } };
export const roleKey = (url) => slugOf(url).replace(/-[0-9a-f]{8}$/, "").replace(new RegExp(`-(?:${CITY})(?=-|$)`, "g"), "").replace(/-\d+$/, "").replace(/-+/g, "-");
const cityRank = (url) => (/warszawa|warsaw/.test(slugOf(url)) ? 0 : /remote/.test(slugOf(url)) ? 1 : 2);

// One link per role: the one already stored, else Warsaw, else remote.
export function pickOnePerRole(urls, known = new Set()) {
  const best = new Map();
  const rank = (u) => (known.has(u) ? -1 : cityRank(u));
  for (const u of urls) {
    const k = roleKey(u), b = best.get(k);
    if (b === undefined || rank(u) < rank(b)) best.set(k, u);
  }
  return [...best.values()].sort((a, b) => rank(a) - rank(b));
}

// The employer's own application link, where the board publishes it.
export function applyLink(html) {
  const m = String(html).replace(/\\+"/g, '"').replace(/\\u0026/g, "&").match(/"applyUrl":"(https?:\/\/[^"\\]+)"/);
  if (!m) return null;
  const url = decode(m[1]);
  return jobBoardOf(url) ? null : url;
}

// The contract label printed on a Just Join IT or Rocket Jobs listing. Similar
// jobs further down print theirs in a span, so only the listing's own div counts.
export function contractLabel(html) {
  const m = String(html).match(/>((?:(?:B2B|UoP|Umowa o pracę|Permanent)(?:, )?)+)<\/div>/);
  return m ? m[1] : null;
}

function fromPosting(p, url, html) {
  const places = [p.jobLocation].flat().filter(Boolean).map((l) => l.address || {});
  const inPoland = places.some((a) => /^(pl|poland|polska)$/i.test(String(a.addressCountry?.name || a.addressCountry || "")));
  return {
    title: oneLine(p.title), company: oneLine(p.hiringOrganization?.name), url,
    location: joinLoc(places.map((a) => a.addressLocality), inPoland ? "Poland" : places.map((a) => a.addressCountry?.name || a.addressCountry)),
    description: plainText(p.description), posted_at: isoDate(p.datePosted),
    meta: { apply_url: applyLink(html), mode: /telecommute/i.test(String(p.jobLocationType)) ? "remote" : null, salary: !!p.baseSalary, employment: contractLabel(html) || p.employmentType || null },
  };
}

// Opens the postings not stored yet. One bad page does not lose the board, but
// a board that serves no readable page at all is a failure, not an empty night.
async function openEach(urls, http, read) {
  const jobs = [];
  let failed = 0, last = null;
  await Promise.all(urls.map(async (url) => {
    try {
      const job = read(await http.text(url), url);
      if (job?.title && job.company) jobs.push(job); else failed++;
    } catch (err) { failed++; last = err; }
  }));
  if (urls.length >= 5 && !jobs.length) throw last || new FetchProblem("bad_data", { url: urls[0], detail: "no posting could be read" });
  return { jobs, failed };
}

// With `since`, only links the site says changed after that date.
const locsSince = (xml, since) => [...String(xml).matchAll(/<url>([\s\S]*?)<\/url>/g)]
  .filter(([, u]) => { const at = Date.parse(u.match(/<lastmod>([^<]+)/)?.[1]); return Number.isNaN(at) || at >= since; }).flatMap(([, u]) => locs(u));
const locs = (xml) => [...String(xml).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => decode(m[1]));

async function sitemap({ list, path }, http, { known = new Set(), maxNew = MAX_NEW, since = null } = {}) {
  const xml = await http.text(list), first = locs(xml);
  if (!first.length) throw new FetchProblem("bad_data", { url: list, detail: "the list of jobs was empty" });
  const parts = first.every((u) => /\.xml$/.test(u)) ? await Promise.all(first.map((u) => http.text(u))) : [xml];
  const urls = parts.flatMap(locs).filter((u) => u.includes(path));
  const recent = since ? parts.flatMap((p) => locsSince(p, since)).filter((u) => u.includes(path)) : urls;
  if (!urls.length) throw new FetchProblem("bad_data", { url: list, detail: "no job links in the list" });
  const wanted = pickOnePerRole(recent.filter((u) => fits(slugOf(u).replace(/-/g, " "))), known).filter((u) => !known.has(u));
  const { jobs, failed } = await openEach(wanted.slice(0, maxNew), http, (html, url) => {
    const p = jobPostingData(html)[0];
    return p && fromPosting(p, url, html);
  });
  return { jobs, urls, complete: true, waiting: Math.max(0, wanted.length - maxNew) + failed };
}

const NOFLUFF_PAGES = ["business-analyst", "project-manager", "consulting", "finance", "business-intelligence", "other"];
async function nofluff({ host }, http, { known = new Set(), maxNew = MAX_NEW } = {}) {
  const urls = new Set();
  for (const c of NOFLUFF_PAGES) {
    // Pages add up: page 5 shows the first hundred. That is as far as it goes.
    const html = await http.text(`https://${host}/${c}?page=5`);
    for (const m of html.matchAll(/href="(\/job\/[^"?#]+)/g)) urls.add(`https://${host}${m[1]}`);
  }
  if (!urls.size) throw new FetchProblem("bad_data", { url: `https://${host}`, detail: "no job links on the category pages" });
  const wanted = pickOnePerRole([...urls].filter((u) => fits(slugOf(u).replace(/-/g, " "))), known).filter((u) => !known.has(u));
  const { jobs } = await openEach(wanted.slice(0, maxNew), http, (html, url) => {
    const p = jobPostingData(html)[0];
    if (!p) return null;
    const job = fromPosting(p, url, html);
    // The structured description leaves out the requirements, which the page shows.
    const seen = plainText((html.match(/<common-posting-content-wrapper[\s\S]*?<\/common-posting-content-wrapper>/) || html.match(/<main[\s\S]*?<\/main>/) || [""])[0]);
    // No Fluff Jobs marks B2B offers CONTRACTOR, and only employment contracts FULL_TIME.
    if (p.employmentType === "FULL_TIME") job.meta.employment = "Permanent";
    return { ...job, description: seen.length > job.description.length ? seen : job.description };
  });
  return { jobs, urls: [...urls], complete: false };
}

const SEARCHES = ["business analyst", "strategy consultant", "management consultant", "transformation", "program manager", "project manager", "PMO", "business operations", "chief of staff", "process improvement"];
async function himalayas({ host }, http, { pages = 3 } = {}) {
  const jobs = new Map();
  for (const q of SEARCHES) {
    for (let p = 1; p <= pages; p++) {
      const url = `https://${host}/jobs/api/search?country=PL&q=${encodeURIComponent(q)}&page=${p}`;
      const d = await http.json(url);
      if (!Array.isArray(d?.jobs)) throw new FetchProblem("bad_data", { url, detail: "no jobs array" });
      for (const j of d.jobs) {
        // An empty list means anywhere. Otherwise Poland has to be on it.
        const where = j.locationRestrictions || [];
        if (!j.guid || !fits(j.title, j.companyName) || (where.length && !where.includes("Poland"))) continue;
        jobs.set(j.guid, {
          title: oneLine(j.title), company: oneLine(j.companyName), url: j.guid,
          location: where.length === 1 ? "Poland" : `Remote, Poland${where.length ? ` and ${where.length - 1} other countries` : " or anywhere"}`,
          description: plainText(j.description), posted_at: isoDate(typeof j.pubDate === "number" ? j.pubDate * 1000 : j.pubDate),
          meta: { mode: "remote", salary: !!j.minSalary },
        });
      }
      if (d.jobs.length < 20) break;
    }
  }
  return { jobs: [...jobs.values()], urls: [...jobs.keys()], complete: false };
}

const PAGE_LISTS = ["consulting", "business-analyst", "project-manager", "strategy", "banking-financial-services", "finance"];
async function michaelpage({ host }, http, { known = new Set(), maxNew = MAX_NEW } = {}) {
  const found = new Map();
  for (const c of PAGE_LISTS) {
    const html = await http.text(`https://www.${host}/en/jobs/${c}`);
    for (const tile of html.split(/<div about="/).slice(1)) {
      const path = tile.match(/^([^"]+)"/)?.[1]?.split("?")[0];
      const title = oneLine((tile.match(/<h3>([\s\S]*?)<\/h3>/) || [])[1]);
      if (!path || !/\/job-detail\//.test(path) || !title) continue;
      found.set(`https://www.${host}${path}`, { title, location: oneLine((tile.match(/class="job-location">([\s\S]*?)<\/div>/) || [])[1]) });
    }
  }
  if (!found.size) throw new FetchProblem("bad_data", { url: `https://www.${host}`, detail: "no jobs on the search pages" });
  const wanted = [...found].filter(([u, j]) => fits(j.title) && !known.has(u)).map(([u]) => u);
  const { jobs } = await openEach(wanted.slice(0, maxNew), http, (html, url) => {
    const text = plainText(html), from = text.search(/About Our Client/i), to = text.search(/\n(?:Contact|Quote job ref|Job summary)\n/i);
    if (from < 0) return null;
    return { ...found.get(url), company: "Michael Page", url, location: joinLoc(found.get(url).location, "Poland"), description: text.slice(from, to > from ? to : undefined), posted_at: null, meta: {} };
  });
  return { jobs, urls: [...found.keys()], complete: false };
}

export const JOB_BOARD_READERS = { sitemap, nofluff, himalayas, michaelpage };

// --- the same role on two sites --------------------------------------------------

const ALIASES = { citigroup: "citi", "ernst and young": "ey", "ey gds": "ey", pricewaterhousecoopers: "pwc", "the boston consulting": "bcg", "boston consulting": "bcg", "hsbc service delivery": "hsbc", "ubs business solutions": "ubs" };
// "Capco Poland", "CAPCO POLAND Sp. z o.o." and "Capco" are one employer.
export function companyKey(name) {
  const k = String(name || "").toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/&/g, " and ").replace(/\bsp\.?\s*z\.?\s*o\.?\s*o\.?(?:\s*sp\.?\s*k\.?)?/g, " ").replace(/\bs\.\s*a\.?(?=\s|$)|\bsp\.?\s*k\.?(?=\s|$)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(?:spolka|akcyjna|ltd|limited|gmbh|inc|llc|plc|ag|nv|bv|group|polska|poland|polsce|sa|oddzial w)\b/g, " ")
    .replace(/\s+/g, " ").trim();
  // "YourITeams" and "Your ITeams" are one firm too.
  return (ALIASES[k] || k || String(name || "").toLowerCase()).replace(/ /g, "");
}
