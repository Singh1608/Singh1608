// Is one posting still open, and what does it say?
//
//   checkPosting(url, http) -> { state, source, reason, text, posted_at, meta }
//
// state is "open", "closed" or "unconfirmed". Closed needs definite evidence:
// the platform says so, a 404, a closure notice, or an expiry date that has
// passed. Open needs evidence too. A page that answers but shows no readable
// posting counts as unconfirmed: Workday pages always answer 200, even for jobs
// that are gone, and the old build recorded all 187 of them as live every night.

import { formQuestions } from "../scoring/eligibility.js";
import { isoDate, plainText, MAX_TEXT } from "../text.js";

const open = (source, extra = {}) => ({ state: "open", source, ...extra });
const closed = (source, reason, extra = {}) => ({ state: "closed", source, reason, ...extra });
const unconfirmed = (source, reason) => ({ state: "unconfirmed", source, reason });

const MODES = { remote: "remote", hybrid: "hybrid", onsite: "onsite", "on-site": "onsite", "on site": "onsite" };
const modeOf = (v) => MODES[String(v || "").toLowerCase()] || null;

async function greenhouse(u, http) {
  const m = u.pathname.match(/^\/([^/]+)\/jobs\/(\d+)/);
  if (!m) return null;
  const d = await http.json(`https://boards-api.greenhouse.io/v1/boards/${m[1]}/jobs/${m[2]}?pay_transparency=true&questions=true`);
  return open("Greenhouse", { posted_at: isoDate(d.first_published), text: plainText(d.content), meta: { salary: (d.pay_input_ranges || []).length > 0, form: formQuestions((d.questions || []).map((q) => q.label)) } });
}

async function lever(u, http) {
  const m = u.pathname.match(/^\/([^/]+)\/([0-9a-f-]{36})/i);
  if (!m) return null;
  const d = await http.json(`https://api.${u.hostname.includes(".eu.") ? "eu." : ""}lever.co/v0/postings/${m[1]}/${m[2]}`);
  return open("Lever", {
    posted_at: isoDate(d.createdAt),
    text: [d.descriptionPlain, ...(d.lists || []).map((l) => `${l.text}\n${plainText(l.content)}`), d.additionalPlain].filter(Boolean).join("\n").slice(0, MAX_TEXT),
    meta: { salary: !!(d.salaryRange?.min || d.salaryRange?.max), mode: modeOf(d.workplaceType) },
  });
}

async function smartrecruiters(u, http) {
  const m = u.pathname.match(/^\/([^/]+)\/(\d+)/);
  if (!m) return null;
  const d = await http.json(`https://api.smartrecruiters.com/v1/companies/${m[1]}/postings/${m[2]}`);
  if (d.active === false) return closed("SmartRecruiters", "SmartRecruiters marks this posting inactive");
  const loc = d.location || {};
  return open("SmartRecruiters", {
    posted_at: isoDate(d.releasedDate),
    text: plainText(Object.values(d.jobAd?.sections || {}).map((x) => `${x?.title || ""}\n${x?.text || ""}`).join("\n")),
    meta: { mode: loc.remote ? "remote" : loc.hybrid ? "hybrid" : null },
  });
}

async function ashby(u, http) {
  const m = u.pathname.match(/^\/([^/]+)\/([0-9a-f-]{36})/i);
  if (!m) return null;
  const d = await http.json(`https://api.ashbyhq.com/posting-api/job-board/${m[1]}?includeCompensation=true`);
  const job = (d.jobs || []).find((j) => String(j.id) === m[2] || String(j.jobUrl || "").includes(m[2]));
  if (!job) return closed("Ashby", "no longer on the employer's Ashby board");
  return open("Ashby", {
    posted_at: isoDate(job.publishedAt),
    text: (job.descriptionPlain || plainText(job.descriptionHtml)).slice(0, MAX_TEXT),
    meta: { salary: !!job.compensation?.compensationTierSummary, mode: modeOf(job.workplaceType) || (job.isRemote ? "remote" : null) },
  });
}

async function workday(u, http) {
  const rec = u.pathname.match(/^\/recruiting\/([^/]+)\/(.+)$/);
  const tenant = rec ? rec[1] : u.hostname.split(".")[0];
  const rest = (rec ? rec[2] : u.pathname.replace(/^\/[a-z]{2}-[A-Z]{2}\//, "/").slice(1)).replace(/\/apply\/?$/, "").replace(/\/$/, "");
  if (!/\/job\//.test(rest)) return null;
  const d = await http.json(`https://${u.host}/wday/cxs/${tenant}/${rest}`);
  const info = d?.jobPostingInfo;
  if (!info) return unconfirmed("Workday", "Workday's answer had no posting in it");
  if (info.endDate && Date.parse(info.endDate) < Date.now() - 86_400_000) return closed("Workday", `posting ended ${info.endDate.slice(0, 10)}`);
  return open("Workday", { posted_at: isoDate(info.startDate), text: plainText(info.jobDescription), meta: { mode: modeOf(info.remoteType) } });
}

// Whole phrases that only appear when a posting is gone. Bare words such as
// "closed" and "expired" turn up on open postings too.
const CLOSED_TEXT = [
  /no longer (?:available|accepting applications|open|active|being accepted|online)/i,
  /(?:job|position|role|vacancy|posting|opening|requisition|offer)\s+(?:has|have)\s+(?:been\s+)?(?:filled|closed|expired|removed|taken down)/i,
  /(?:job|position|role|vacancy|posting|opening|offer)\s+(?:is|was)\s+(?:now\s+)?(?:closed|expired|no longer)/i,
  /(?:this|the)\s+(?:job|position|role|vacancy|posting|opening)\s+(?:could not be found|was not found|does not exist|doesn't exist)/i,
  /applications?\s+(?:are|is)\s+(?:now\s+)?closed/i,
  /(?:we are|we're) no longer (?:accepting|recruiting|hiring for)/i,
  /(?:job|posting|position|vacancy) (?:not found|expired)\b/i,
  /oferta\s+(?:pracy\s+)?(?:wygasła|jest\s+nieaktualna|nieaktualna|została\s+(?:zamknięta|zakończona|wycofana))/i,
  /ogłoszenie\s+(?:wygasło|(?:jest\s+)?nieaktualne|zostało\s+zakończone)/i,
  /rekrutacja\s+(?:została\s+)?zakończona/i,
  /nie\s+przyjmujemy\s+już\s+(?:aplikacji|zgłoszeń)/i,
  /(?:stelle|stellenanzeige|position)\s+(?:ist\s+)?(?:nicht\s+mehr\s+verfügbar|bereits\s+besetzt)/i,
];

export function closureNotice(text) {
  for (const re of CLOSED_TEXT) {
    const m = String(text).match(re);
    if (m) return m[0].trim();
  }
  return null;
}

// schema.org JobPosting blocks, which most career sites publish for Google.
export function jobPostingData(html) {
  const out = [];
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(m[1].trim());
      for (const it of Array.isArray(parsed) ? parsed : parsed["@graph"] || [parsed]) {
        if (it && /JobPosting/.test(String(it["@type"]))) out.push(it);
      }
    } catch { /* malformed blocks are common */ }
  }
  return out;
}

// Less text than this is a page shell that fills in with JavaScript.
const MIN_PAGE_TEXT = 400;

async function page(url, http) {
  const { data: html, url: landedAt } = await http.text(url, { full: true });
  const landed = new URL(landedAt);
  if (landedAt !== url) {
    if (/\/(jobs|careers|search|embed|job-search|vacancies)\/?$/i.test(landed.pathname)) return closed("careers page", "link now goes to the careers home page");
    if (landed.searchParams.get("error") === "true") return closed("careers page", "link now goes to the job board with an error");
  }
  const posts = jobPostingData(html);
  const posted_at = isoDate(posts.map((p) => p.datePosted).find(Boolean));
  const until = posts.map((p) => p.validThrough).find(Boolean);
  if (until && Date.parse(until) < Date.now() - 86_400_000) return closed("careers page", `listing expired on ${String(until).slice(0, 10)}`, { posted_at });

  const visible = plainText(html);
  const notice = closureNotice(visible);
  if (notice) return closed("careers page", `page says "${notice.slice(0, 80)}"`, { posted_at });

  const ld = posts.find((p) => p.description);
  const text = ld ? plainText(ld.description) : visible;
  if (!ld && text.length < MIN_PAGE_TEXT) return unconfirmed("careers page", "the page answers but shows no readable posting");
  return open("careers page", {
    posted_at, text,
    meta: { salary: posts.some((p) => p.baseSalary), mode: posts.some((p) => /telecommute/i.test(String(p.jobLocationType))) ? "remote" : null },
  });
}

const REASONS = {
  refused: (e) => `the site refused the check (HTTP ${e.status})`,
  timeout: () => "the site did not answer in time",
  network: () => "the site could not be reached",
  server_error: (e) => `the site had an error (HTTP ${e.status})`,
  skipped: () => "not checked: the employer's site was refusing requests, or the run ran out of time",
  bad_data: () => "the site's answer could not be read",
};

export async function checkPosting(url, http) {
  let u;
  try { u = new URL(url); } catch { return unconfirmed("none", "not a valid link"); }
  const h = u.hostname;
  let source = "careers page";
  try {
    if (/^(job-)?boards(\.eu)?\.greenhouse\.io$/.test(h)) { source = "Greenhouse"; const r = await greenhouse(u, http); if (r) return r; }
    else if (/^jobs(\.eu)?\.lever\.co$/.test(h)) { source = "Lever"; const r = await lever(u, http); if (r) return r; }
    else if (h === "jobs.smartrecruiters.com") { source = "SmartRecruiters"; const r = await smartrecruiters(u, http); if (r) return r; }
    else if (h === "jobs.ashbyhq.com") { source = "Ashby"; const r = await ashby(u, http); if (r) return r; }
    else if (/\.myworkday(jobs|site)\.com$/.test(h)) { source = "Workday"; return (await workday(u, http)) || unconfirmed("Workday", "not a link to one posting"); }
    source = "careers page";
    return await page(url, http);
  } catch (err) {
    if (err.kind === "not_found") return closed(source, `${source === "careers page" ? "link returns" : `${source} no longer has this posting:`} HTTP ${err.status}`);
    return unconfirmed(source, REASONS[err.kind]?.(err) || err.message);
  }
}
