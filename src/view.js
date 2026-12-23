// The list as he sees it: scored, grouped and labelled. Used by the page, the
// morning head-hunt and the CLI, so all three rank roles the same way.

import { categorize } from "./scoring/category.js";
import { bandOf, scoreRole } from "./scoring/headhunter.js";
import { atsMatch } from "./scoring/ats.js";
import { companyKey, jobBoardOf } from "./jobboards.js";
import { normTitle } from "./scrape.js";
import { latestScores, loadJobs } from "./store.js";

export const MAX_PER_COMPANY = 5;
export const MIN_AUTO = 55; // an unread role needs this to be worth reading
export const MAX_AGE_DAYS = 60; // his rule: nothing posted longer ago than this

// By the employer's posting date. Without one, by the day it was first found: a
// role seen 61 days ago was posted at least that long ago.
const daysSince = (iso, now) => (iso ? Math.max(0, Math.floor((now - Date.parse(iso)) / 86_400_000)) : null);
export const tooOld = (job, now = Date.now()) => (daysSince(job.posted_at, now) ?? daysSince(job.first_seen, now) ?? 0) > MAX_AGE_DAYS;

const PLACES = [
  ["Warsaw", /\b(warsaw|warszawa|warschau)\b/i], ["Kraków", /\b(krak[oó]w|cracow)\b/i], ["Wrocław", /wroc[lł]aw/i],
  ["Gdańsk", /gda[nń]sk|gdynia|sopot|tricity|tr[oó]jmiasto/i], ["Poznań", /pozna[nń]/i], ["Łódź", /([lł][oó]d[zź])\b/i],
  ["Katowice", /katowice|gliwice/i], ["Lublin", /lublin/i], ["Szczecin", /szczecin/i], ["Rzeszów", /rzesz[oó]w/i],
  ["Bydgoszcz", /bydgoszcz/i], ["Białystok", /bia[lł]ystok/i], ["Toruń", /toru[nń]/i],
];
export function placeOf(job) {
  let path = "";
  try { path = decodeURIComponent(new URL(job.url).pathname).replace(/[-_/]+/g, " "); } catch { /* no usable path */ }
  const find = (s) => PLACES.filter(([, re]) => re.test(s || "")).map(([name]) => name);
  const cities = find(job.location).length ? find(job.location) : find(`${job.title} ${path}`);
  const mode = job.features?.mode;
  const base = cities.length > 2 ? `${cities[0]} +${cities.length - 1}` : cities.join(", ") || "Poland";
  return mode && mode !== "onsite" ? `${base} · ${mode}` : base;
}

// group: which part of the page a role belongs in
//   apply     head-hunted, verdict APPLY or APPLY + TAILOR
//   unread    promising on the automatic estimate, full posting not scored yet
//   stretch   head-hunted, STRETCH
//   low       head-hunted SKIP, or a low estimate
//   excluded  needs a language he does not speak, only takes people already in
//             Poland, or marked EXCLUDED
//   old       posted over MAX_AGE_DAYS ago: on no list, but kept in the data so a
//             role he applied to stays under Applied
//   closed    no longer open
function groupOf({ job, deep, auto, now }) {
  if (job.state === "closed" || deep?.verdict === "CLOSED") return "closed";
  if (tooOld(job, now)) return "old";
  if (auto.excluded || deep?.verdict === "EXCLUDED") return "excluded";
  if (deep) return /^APPLY/.test(deep.verdict) ? "apply" : deep.verdict === "STRETCH" ? "stretch" : "low";
  return auto.total >= MIN_AUTO ? "unread" : "low";
}
const GROUP_ORDER = ["apply", "unread", "stretch", "low", "excluded", "old", "closed"];

export function buildView(jobs, scores, now = Date.now()) {
  const roleOf = (j) => `${companyKey(j.company)}|${normTitle(j.title)}`;
  // One listing of a role saying "Poland-based only" speaks for all of them.
  const limited = new Map(jobs.filter((j) => j.features?.eligibility?.limit).map((j) => [roleOf(j), scoreRole(j, j.features).excluded]));
  const roles = jobs.filter((j) => !j.gated_reason).map((job) => {
    const deep = scores.get(job.id) || null;
    const own = job.estimate || scoreRole(job, job.features);
    const auto = { ...own, excluded: own.excluded || limited.get(roleOf(job)) || null };
    const score = deep ? deep.score : auto.total;
    return {
      job, deep, auto, score,
      id: job.id, company: job.company, title: job.title, url: job.url,
      group: groupOf({ job, deep, auto, now }),
      // "read": scored from the whole posting. "estimate": keyword rules, or
      // the title alone when the posting has not been read.
      score_kind: deep ? "read" : "estimate",
      band: bandOf(score),
      verdict: deep?.verdict || null,
      gap: deep?.gap || null,
      stale_score: !!(deep && job.text_hash && deep.text_hash && deep.text_hash !== job.text_hash),
      excluded: auto.excluded,
      via: jobBoardOf(job.url),
      apply_url: job.meta?.apply_url || null,
      permit: job.features?.eligibility?.permit || job.features?.form?.permit || null,
      asks_location: job.features?.form?.location || null,
      welcome: job.features?.eligibility?.welcome || null,
      contract: job.features?.contract || null,
      place: placeOf(job),
      category: categorize(job.title),
      state: job.state, state_source: job.state_source, state_reason: job.state_reason,
      confirmed_at: job.confirmed_at, closed_at: job.closed_at,
      first_seen: job.first_seen, posted_at: job.posted_at,
      age_days: daysSince(job.posted_at, now),
      similar: 0, held_back: null,
    };
  });

  roles.sort((a, b) =>
    GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group) ||
    b.score - a.score ||
    (a.state === "unconfirmed") - (b.state === "unconfirmed") || // same score: the confirmed one first
    (a.age_days ?? 9999) - (b.age_days ?? 9999) || a.company.localeCompare(b.company));

  // One card for the same title listed several times, and no employer filling
  // the list. Held-back roles stay in the data and show under "All".
  // Confirmed roles go first, so one that may be gone never hides one that is open.
  const twins = new Map(), perCompany = new Map();
  for (const r of [...roles].sort((a, b) => (a.state === "unconfirmed") - (b.state === "unconfirmed"))) {
    if (["closed", "old", "excluded", "low"].includes(r.group)) continue;
    const who = companyKey(r.company), k = roleOf(r);
    if (twins.has(k)) { twins.get(k).similar++; r.held_back = "same title as a role above"; continue; }
    twins.set(k, r);
    const n = perCompany.get(who) || 0;
    if (n >= MAX_PER_COMPANY) r.held_back = `beyond the best ${MAX_PER_COMPANY} at ${r.company}`;
    else perCompany.set(who, n + 1);
  }
  return roles;
}

export async function loadView(db, { withText = false } = {}) {
  const [jobs, scores] = await Promise.all([loadJobs(db, { withText }), latestScores(db)]);
  return buildView(jobs, scores);
}

const LIST_FIELDS = [
  "id", "company", "title", "url", "group", "score", "score_kind", "band", "verdict", "gap", "stale_score", "excluded", "place", "category",
  "state", "state_source", "state_reason", "confirmed_at", "closed_at", "first_seen", "posted_at", "age_days", "similar", "held_back",
  "via", "apply_url", "permit", "asks_location", "welcome", "contract",
];
export const listItem = (r) => Object.fromEntries(LIST_FIELDS.filter((k) => r[k] !== null && r[k] !== false && r[k] !== 0 && r[k] !== undefined).map((k) => [k, r[k]]));

export function detailOf(r) {
  return {
    ...listItem(r),
    why: r.job.why,
    estimate: { total: r.auto.total, basis: r.auto.basis, parts: r.auto.parts },
    reading: r.deep ? { score: r.deep.score, verdict: r.deep.verdict, gap: r.deep.gap, summary: r.deep.summary, parts: r.deep.parts, scored_at: r.deep.scored_at } : null,
    ats: r.job.estimate_ats || atsMatch(r.job, r.job.features),
  };
}
