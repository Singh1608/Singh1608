// Link legitimacy and fit scoring.
//
// Two separate questions, deliberately kept apart:
//
//   1. Does this link lead somewhere he can apply?
//      The employer's own system, or one of the job boards read directly in
//      jobboards.js, whose listings are checked every night. Any other
//      aggregator is a stale copy with an extra hop, and is not usable.
//
//   2. Would this role screen his CV in?
//      A score, because fit is a matter of degree.

import { excludedByTitle, requiresOtherLanguage } from "../filters.js";
import { BOARDS } from "../boards.js";
import { jobBoardOf } from "../jobboards.js";

// --- 1. link legitimacy -----------------------------------------------------

// Hosts that ARE an employer's own applicant tracking system.
const FIRST_PARTY_ATS = [
  "boards.greenhouse.io", "job-boards.greenhouse.io",
  "jobs.lever.co", "jobs.ashbyhq.com",
  "myworkdayjobs.com", "myworkdaysite.com",
  "smartrecruiters.com", "recruitee.com", "personio.de", "teamtailor.com",
  "icims.com", "taleo.net", "successfactors.com", "oraclecloud.com",
  "eightfold.ai", "avature.net", "workable.com", "jobvite.com",
  "bamboohr.com", "phenompeople.com", "brassring.com", "csod.com",
  // Added with the traced boards. "lever.co" covers the EU host
  // (jobs.eu.lever.co), which "jobs.lever.co" does not match.
  "lever.co", "jobs.deel.com", "erecruiter.pl", "personio.com", "traffit.com", "breezy.hr", "pinpointhq.com",
];

// Employer career domains that the company-name heuristic misses — short
// names ("EY") or sub-brands ("PwC Strategy&") that do not appear as a
// recognisable stem in their own hostname.
const KNOWN_EMPLOYER_HOSTS = [
  "careers.ey.com", "jobs-cee.pwc.com", "jobs.deloittece.com",
  "apply.deloitte.com", "careers.bcg.com", "talent.bain.com",
  "mckinsey.com", "careers.mastercard.com", "accenture.com",
  "jobs.kpmg.com", "careers.pwc.com", "jobs.ey.com",
  // Every employer-domain career site among the traced boards (Phenom,
  // SuccessFactors, Teamtailor on the employer's own host). Without this,
  // three-letter names defeat the stem check below — jobs.gft.com and
  // jobs.gsk.com would be judged "unknown" and their roles hidden.
  ...BOARDS.map((b) => b.host).filter((h) => h && !/myworkday|oraclecloud/.test(h)),
];

// Job boards and aggregators. Every one of these was found in the feed or is
// a common Poland/consulting board, and none of them is an employer.
const AGGREGATORS = [
  "workopia.io", "wizbii.com", "efinancialcareers.com", "accaglobal.com",
  "managementconsulted.com", "linkedin.com", "indeed.", "glassdoor",
  "jooble", "neuvoo", "talent.com", "ziprecruiter", "monster.",
  "totaljobs", "reed.co.uk", "jobtome", "careerjet", "adzuna", "simplyhired",
  "pracuj.pl", "nofluffjobs", "justjoin.it", "bulldogjob", "englishjobs.pl",
  "jobs.pl", "gowork.pl", "olx.pl", "google.com/search",
];

export function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

// A board root rather than one posting — applying to it is impossible.
export function isBoardRoot(url, title) {
  if (/job board|all (open )?roles|careers page/i.test(title || "")) return true;
  try {
    const { pathname, search } = new URL(url);
    const segments = pathname.split("/").filter(Boolean);
    if (search) return false;
    // e.g. job-boards.greenhouse.io/xebiacee  -> board, no job id
    if (segments.length <= 1) return true;
    // A two-segment path is a board only when its last part is a listing
    // word. The earlier rule — "two segments and no run of four digits" —
    // also caught real postings whose ids are short or alphanumeric:
    // Workable /j/8F2A1C3D9E, Recruitee /o/business-analyst, Breezy /p/a1b2c3.
    if (segments.length === 2 && /^(jobs?|careers?|openings|positions|search|vacancies|praca|kariera)$/i.test(segments[1])) return true;
  } catch {
    return false;
  }
  return false;
}

export function classifyLink(url, company = "") {
  const h = hostOf(url);
  if (!h) return { ok: false, kind: "broken", host: h };
  if (jobBoardOf(url)) return { ok: true, kind: "job board", host: h };
  for (const a of AGGREGATORS) {
    if (h.includes(a)) return { ok: false, kind: "aggregator", host: h };
  }
  for (const p of FIRST_PARTY_ATS) {
    if (h.includes(p)) return { ok: true, kind: "ats", host: h };
  }
  for (const e of KNOWN_EMPLOYER_HOSTS) {
    if (h.includes(e)) return { ok: true, kind: "employer", host: h };
  }
  const stem = company.toLowerCase().replace(/[^a-z]/g, "").slice(0, 6);
  if (stem.length >= 4 && h.replace(/[^a-z]/g, "").includes(stem)) {
    return { ok: true, kind: "employer", host: h };
  }
  // Unrecognised host, unrecognisable as the employer's. Treated as unusable
  // rather than given the benefit of the doubt: the whole point is that a link
  // he clicks should land on the employer's own form.
  return { ok: false, kind: "unknown", host: h };
}

// --- 2. fit scoring ---------------------------------------------------------
//
// Weighted to what actually gets a CV through a screen for this profile:
// four years post-MiM, management consulting inside a bank, operating-model
// and finance-transformation delivery. Signals are additive and each one
// records why it fired, so a role can explain its own score.

// Ordered strongest first. Only the BEST match counts, not the sum: a
// "Strategy Consultant — Operating Model Design" should not out-score a
// genuinely better role just by matching two overlapping phrases for the same
// single job.
const TITLE_SIGNALS = [
  { re: /\b(finance transformation|cfo advisory|finance strategy|financial transformation|finance operating model)\b/i,
    pts: 4, why: "finance transformation — his Deloitte practice and the Al-Ghurair treasury redesign" },
  { re: /\b(business transformation|transformation consultant|operating model|target operating model|organi[sz]ational design|org design)\b/i,
    pts: 4, why: "transformation and operating-model design — the FAB coverage redesign and Al-Ghurair TOM" },
  { re: /\b(management consultant|strategy consultant|strategy (and|&) transformation|transformation (and|&) strategy)\b/i,
    pts: 4, why: "management/strategy consulting, which is his current title" },
  { re: /\b(strategy analyst|senior associate|corporate strategy|business strategy|commercial strategy|strategy (and|&) operations|corporate development|market entry|m&a|due diligence)\b/i,
    pts: 3, why: "strategy and corporate development — the Kazakhstan market-entry case is exactly this shape" },
  { re: /\b(strategy (?:(?:and|&) )?(?:ops|manager|associate|lead)|(?:ops|operations) (?:and|&) strategy|strategic (?:operations|initiatives|projects|finance)|biz ?ops|business (?:ops|operations))\b/i,
    pts: 3, why: "strategy and operations, the mix of work in the Group Head of Wholesale Banking's Office" },
  { re: /\b(office of the c[efo]o|c[efo]o(?:['’]s)? office|staff to the c[efo]o|associate general manager|founder'?s'? associate)\b/i,
    pts: 3, why: "working beside the person who runs the business, as in the current role" },
  { re: /\b(chief of staff|business management|business manager)\b/i,
    pts: 3, why: "chief-of-staff shape, matching the Group Head of Wholesale Banking's Office" },
  { re: /\b(senior consultant|consultant|consulting)\b/i,
    pts: 2, why: "consulting role at his band" },
  { re: /\b(pmo|programme manage|program manage|portfolio manage|programme lead)\b/i,
    pts: 2, why: "PMO / programme management, which he has run at both FAB and Al-Ghurair" },
  { re: /\b(process excellence|operational excellence|process improvement|continuous improvement|lean|six sigma|process (re)?design)\b/i,
    pts: 2, why: "process excellence — Lean Six Sigma plus the 31% Treasury process cut" },
  { re: /\b(?:strategy|strategic|(?:operations|ops) (?:manager|lead)|business associate)\b/i,
    pts: 2, why: "strategy or operations management" },
  { re: /\b(business analyst|business analysis|transformation analyst)\b/i,
    pts: 1, why: "business analysis" },
  { re: /\b(project manager|project management)\b/i,
    pts: 1, why: "project delivery" },
];

// Firms where consulting IS the product, so his consulting record is read as
// directly relevant rather than as adjacent industry experience.
export const CONSULTANCY = /\b(capco|deloitte|pwc|strategy&|ey|ernst|kpmg|accenture|bcg|boston consulting|bain|mckinsey|oliver wyman|alvarez|roland berger|kearney|zs associates|simon-kucher)\b/i;

// Financial services is where he screens best: four years of banking and
// insurance-adjacent delivery is a differentiator there and irrelevant
// elsewhere.
export const FS_EMPLOYER = /\b(capco|bank|banking|citi|goldman|ubs|ing|nordea|santander|mastercard|visa|revolut|wise|klarna|payhawk|affirm|ebury|transfergo|capital\.com|payoneer|mollie|moss|paymentology|binance|blik|worldline|n26|adyen|sumup|deloitte|pwc|ey|kpmg|accenture|bcg|bain|mckinsey|strategy&|oliver wyman|alvarez)\b/i;
export const FS_ROLE = /\b(bank|banking|financial services|payments|capital markets|treasury|wholesale|insurance|fintech|cards)\b/i;

// Industries where his four years read as irrelevant to a screener, however
// well the verbs match.
export const INDUSTRY_MISMATCH = [
  // Stems end in \w* and nouns take an optional plural. Each pattern is closed
  // by \b, so a bare stem can never match a longer word: "life science" missed
  // "Life Sciences", "pharma" missed "pharmaceutical", and "manufactur" and
  // "utilit" below matched nothing at all — those two penalties never fired.
  { re: /\b(life sciences?|healthcare|clinical|pharma\w*|biotech\w*|medical devices?)\b/i, why: "life sciences / healthcare industry" },
  { re: /\b(marketing|advertising|creative agency|brand experience)\b/i, why: "marketing / agency industry" },
  { re: /\b(retail store|hospitality|travel|logistics warehouse)\b/i, why: "industry unrelated to his record" },
  // Added after the first Accenture and PwC sweep. These score full marks on
  // the title — "Management Consultant", "Strategy Consultant" — while the
  // industry is nothing like four years of wholesale banking, and a screener
  // reads the industry first.
  { re: /\b(manufactur\w*|industry 4\.0|smart factory|mes\b|production line|automotive|industrial|shop ?floor|supply chain planning)\b/i,
    why: "manufacturing / industrial, no record to show for it" },
  // "Resources" is what Accenture calls its energy and utilities practice, so
  // "Resources Industry Consultant" is an energy role that names no energy word.
  { re: /\b(energy|oil|gas|utilit\w*|downstream|upstream|mining|power grid|renewable|resources industry|natural resources)\b/i,
    why: "energy / resources, no record to show for it" },
  // HR consulting under the names Mercer and the Big Four use for it. "Talent
  // Strategy Consultant" and "People Strategy Consultant" at Marsh McLennan
  // scored full marks on the strategy-consultant title.
  { re: /\b(human resources|people (and|&) culture|talent (management|strategy)|people (strategy|advisory|analytics)|hr transformation|workforce (strategy|planning)|total rewards?|compensation (and|&) benefits|employee experience)\b/i,
    why: "HR rather than business consulting" },
  { re: /\b(crm|dynamics 365|customer relationship|martech|campaign management|loyalty platform)\b/i,
    why: "CRM implementation rather than management consulting" },
];

export function scoreFit({ title = "", company = "", why = "", location = "" }) {
  const haystack = `${title} ${why}`;
  const reasons = [];
  let score = 0;

  // Best single title match only — see the note on TITLE_SIGNALS.
  const best = TITLE_SIGNALS.find((s) => s.re.test(title));
  if (best) {
    score += best.pts;
    reasons.push(best.why);
  }

  if (FS_EMPLOYER.test(company) || FS_ROLE.test(haystack)) {
    score += 2;
    reasons.push("financial services, where four years of banking delivery is a differentiator");
  }

  if (CONSULTANCY.test(company)) {
    score += 1;
    reasons.push("a consulting firm, so his consulting record reads as directly relevant");
  }

  const penalties = [];
  for (const m of INDUSTRY_MISMATCH) {
    if (m.re.test(haystack)) {
      score -= 3;
      penalties.push(m.why);
    }
  }

  // tier 1 is reserved for roles where the mapping is close to one-to-one.
  const tier = score >= 6 ? 1 : score >= 4 ? 2 : score >= 2 ? 3 : 0;
  return { score, tier, reasons, penalties };
}

// One gate for both questions, so nothing enters the feed that fails either.
//
// The title exclusions are applied here as well as in keep(). keep() only runs
// against postings arriving from a board sweep; anything already stored is
// re-judged through this function, so without the check here a role that got
// in under looser rules would survive every later tightening.
export function assess(job) {
  const link = classifyLink(job.url, job.company);
  const fit = scoreFit(job);
  const problems = [];
  if (!link.ok) problems.push(`link is ${link.kind} (${link.host})`);
  if (isBoardRoot(job.url, job.title)) problems.push("link is a board root, not a posting");
  if (excludedByTitle(job.title)) problems.push("title is outside his track");
  // Title only: stored entries carry no description, and the platforms these
  // roles come from never supplied one. A language requirement is absolute —
  // he cannot acquire German before applying — so it excludes rather than
  // deducts, the same way the Polish rule always has.
  if (requiresOtherLanguage(job.title)) {
    problems.push("requires a language he does not have");
  }
  // A title says little: "Business Analyst" alone scores 1 here. This is only
  // the last word when there is no posting text; otherwise the 100-point score
  // reads the posting and decides.
  const weakTitle = fit.tier === 0 && (job.text || job.description || "").length < 400;
  // Nothing wrong except a plain title: the posting has to be read to know.
  const unread = weakTitle && !problems.length;
  if (weakTitle) problems.push(`fit score ${fit.score} is below the threshold`);
  return { link, fit, usable: problems.length === 0, unread, problems };
}

// Explain the role in his terms rather than the pipeline's. Replaces the
// "Matched on title and Poland location from X's greenhouse board" text,
// which told him nothing about whether to apply.
export function explain(job, fit) {
  const parts = [];
  if (fit.reasons.length) {
    parts.push(fit.reasons[0].charAt(0).toUpperCase() + fit.reasons[0].slice(1));
    if (fit.reasons.length > 1) parts.push(fit.reasons.slice(1).join("; "));
  }
  if (fit.penalties.length) parts.push(`Against it: ${fit.penalties.join("; ")}`);
  return parts.join(". ") + ".";
}
