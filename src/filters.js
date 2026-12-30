// Which postings are worth looking at, judged on title and location.
//
// A language requirement in the body is NOT filtered here. It is read clause by
// clause in scoring/headhunter.js and shown on the page as "Excluded", with the
// reason. The old build also dropped any posting containing "polish language",
// which threw away roles that merely offered Polish classes.

import { createHash } from "node:crypto";

// Must stay byte-compatible: ids tie stored scores and tracking to a role.
export function jobId(company, url) {
  const slug = company.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24);
  return `${slug}-${createHash("sha256").update(url).digest("hex").slice(0, 8)}`;
}

// --- filters ----------------------------------------------------------------

const LOCATION_KEYWORDS = [
  "poland", "warsaw", "warszawa", "krakow", "kraków", "wroclaw", "wrocław",
  "gdansk", "gdańsk", "gdynia", "poznan", "poznań", "lodz", "łódź", "katowice",
  "cracow", "gliwice", "lublin", "szczecin", "bydgoszcz", "rzeszow", "rzeszów", "bialystok",
  "białystok", "torun", "toruń", "sopot", "trojmiasto", "trójmiasto", "polska", "emea remote",
];

const ROLE_KEYWORDS = [
  "consultant", "consulting", "senior associate", "corporate strategy",
  "business strategy", "commercial strategy", "strategy analyst",
  "strategic planning", "strategy & operations", "strategy and operations",
  "corporate development", "transformation", "target operating model",
  "change management", "business analyst", "business analysis",
  "chief of staff", "business manager", "business management",
  "business operations", "pmo", "programme manager", "program manager",
  "programme management", "program management", "project manager",
  "process improvement", "process excellence", "operational excellence",
  "continuous improvement", "process analyst", "business process",
  "operations analyst",
  "bizops", "biz ops", "business ops", "chief executive's office",
  "associate general manager", "business associate", "founder's associate", "founders associate",
];

// Strategy and operations jobs under the many titles employers give them:
// "Strategy & Ops Associate", "Strategy Manager", "Strategic Operations Lead",
// "Operations Manager (Strategy)", "Office of the CEO".
const LEVEL = "manager|associate|lead|specialist|consultant|advis[oe]r|officer|expert|generalist|partner";
const OPS = "operations|ops";
const ROLE_PATTERNS = [
  new RegExp(`\\bstrategy\\b[\\s,/&+-]*(?:and\\s+)?(?:\\w+\\s+){0,2}(?:${OPS}|${LEVEL}|initiatives|projects)\\b`),
  new RegExp(`\\b(?:${OPS})\\b[\\s,/&+-]*(?:and\\s+)?strategy\\b`),
  new RegExp(`\\b(?:${OPS})\\s+(?:${LEVEL})\\b.*\\bstrategy\\b`),
  new RegExp(`\\b(?:${LEVEL})\\b[\\s,(/|&–-]+(?:\\w+[\\s,/|&–-]+){0,4}strategy\\b`),
  new RegExp(`\\bstrategic\\s+(?:\\w+\\s+)?(?:${OPS}|initiatives?|projects?|programs?|programmes?|transformation|finance)\\b`),
  /\b(?:office of the (?:ceo|coo|cfo)|(?:ceo|coo|cfo)(?:'s|’s)? office|staff to the (?:ceo|coo|cfo))\b/,
];
// Strategy for something else: advertising, content, sourcing, HR.
const OTHER_STRATEGY = /\b(?:content|media|social|brand|creative|marketing|seo|sem|paid|campaign|communications?|advertising|commerce|account|accounts|sourcing|procurement|category|partnerships?|alliances?|people|talent|hr|reward|data|cloud|it|ux|design|game|gaming|sports?|trading|investment|deployment|test|testing)\b/;

// "Operations Manager" alone runs a warehouse or a call centre at most employers.
// At a bank, a payments firm or a consultancy it is usually the job he does.
const OPS_MANAGER = new RegExp(`\\b(?:${OPS})\\s+(?:manager|lead)\\b`);
const OTHER_OPS = /\b(?:security|hr|people|talent|it|cloud|network|noc|soc|data|dev|ml|marketing|sales|revenue|warehouse|store|facility|facilities|field|clinical|flight|ground|customer|support|call cent(?:re|er)|contact cent(?:re|er)|accounting|payroll|legal|service desk|graduate|studio|event|events)\b/;
export const OPS_EMPLOYERS = /\b(?:bank|banking|bending spoons|revolut|wise|klarna|payhawk|n26|adyen|sumup|stripe|okx|kraken|binance|affirm|ebury|transfergo|capital\.com|capital com|payoneer|mollie|moss|paymentology|remitly|worldline|nexi|payu|blik|visa|mastercard|citi|citibank|ubs|ing|goldman sachs|hsbc|bny|euroclear|nasdaq|lseg|state street|standard chartered|xtb|capco|deloitte|pwc|ey|kpmg|accenture|bcg|bain|mckinsey|kearney|oliver wyman|simon-kucher)\b/i;

// Matched on whole words, unlike ROLE_KEYWORDS above. The asymmetry is
// deliberate and load-bearing: a missed match costs one absent role, but a
// wrong exclusion silently deletes a real one. "intern" must not kill
// "Internal Consultant", and "head" must not kill "Headcount Planning".
const EXCLUDE_TITLE_KEYWORDS = [
  "senior manager", "engagement manager", "head", "director", "vp",
  "vice president", "partner", "principal", "executive", "president",
  "intern", "internship", "trainee", "apprentice", "junior",
  "graduate programme", "graduate program", "working student", "entry level",
  "praktykant", "praktykant_ka", "praktyki", "staz", "stazysta", "stazystka",
  "sales", "recruitment", "recruiter", "talent acquisition", "customer service",
  "account executive", "security", "cyber", "software engineer", "developer",
  "tax", "audit", "legal", "clinical", "medical", "nurse",
  // Technical delivery roles that slipped through on a "Consultant" or
  // "Business Analyst" prefix. The first real sweep surfaced, among others,
  // "Consultant / Senior Consultant – IAM & Secrets Management Delivery",
  // "Senior AI Engineer – AI Transformation & Delivery" and "Data Business
  // Analyst – GCP / Hadoop". A screener reading his CV against any of these
  // rejects it, so they are noise on a shortlist however well the prefix matched.
  "iam", "secrets management", "identity", "access management",
  "engineer", "architect", "devops", "sre", "gcp", "hadoop", "kafka",
  "machine learning", "data science", "cloud", "platform",
  "qa", "tester", "quality assurance", "frontend", "backend", "fullstack",
  "full stack", "salesforce", "sap", "servicenow",
  // Programming stacks. Added with the traced boards: GFT alone listed 46
  // roles passing every other filter, most of them "Expert iOS Consultant",
  // "Java Consultant" and the like — technical delivery behind a consulting
  // title, the same shape as the IAM roles above. Deliberately absent: SQL and
  // Python, which are on his CV and appear in analyst titles he can do; and
  // "swift" and "embedded", which in banking mean the SWIFT payments network
  // and embedded finance — both squarely his territory, not a language.
  "ios", "android", "java", "javascript", "typescript", "golang", "kotlin",
  "scala", "ruby", "php", "react", "angular", "node.js", "dotnet",
  "mainframe", "cobol", "abap", "firmware", "kubernetes",
  "terraform", "flutter", "unity",
];

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function matchesLocation(location) {
  const l = (location || "").toLowerCase();
  return LOCATION_KEYWORDS.some((k) => l.includes(k));
}

// `company` may be anything that names the employer: a job board's link does too.
export function matchesRole(title, company = "") {
  const t = (title || "").toLowerCase();
  if (ROLE_KEYWORDS.some((k) => t.includes(k))) return true;
  if (ROLE_PATTERNS.some((re) => re.test(t)) && !OTHER_STRATEGY.test(t)) return true;
  return OPS_MANAGER.test(t) && !OTHER_OPS.test(t) && OPS_EMPLOYERS.test(company);
}

export function excludedByTitle(title) {
  // Accents go first: "staż" is "staz", and \b does not see an end after "ż".
  const t = (title || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
    // "Manager/Senior Manager" is open to managers too.
    .replace(/\bmanager\s*(?:\/|or|,)\s*senior manager\b|\bsenior manager\s*(?:\/|or|,)\s*manager\b/g, "manager");
  return EXCLUDE_TITLE_KEYWORDS.some((k) =>
    new RegExp(`\\b${escapeRegExp(k)}\\b`).test(t)
  );
}

// Languages he does not have. English is his working language and the reason
// the whole pipeline filters for English-speaking roles; everything here is a
// hard screen-out, not a weakness — he cannot acquire German by Tuesday.
//
// Arabic is deliberately absent. He works in Dubai and his resume claims no
// languages either way, so excluding it could drop a role he can actually do,
// and an Arabic-required role in Poland is vanishingly rare regardless.
const OTHER_LANGUAGES =
  "german|french|dutch|flemish|spanish|italian|portuguese|polish|czech|slovak|" +
  "hungarian|romanian|bulgarian|croatian|serbian|slovenian|norwegian|swedish|" +
  "danish|finnish|icelandic|russian|ukrainian|turkish|greek|hebrew|japanese|" +
  "korean|mandarin|chinese";

// The Big Four in Poland advertise language-gated roles as "… with German",
// which is why three of the top ten on the shortlist were unreachable. Their
// Workday and SmartRecruiters list APIs return no description, so the title is
// the only place this can be caught.
//
// "\bgerman\b" does not match "Germany": \b needs a non-word character after
// the match, and "y" is one. A role located in Germany is not a role requiring
// German, and conflating them would drop legitimate postings.
const LANGUAGE_REQUIRED = new RegExp(
  [
    `\\bwith\\s+(${OTHER_LANGUAGES})\\b`,
    `\\b(${OTHER_LANGUAGES})[\\s-]speaking\\b`,
    `\\b(${OTHER_LANGUAGES})\\s+speaker`,
    `\\b(fluent|native|proficient|advanced)\\s+(${OTHER_LANGUAGES})\\b`,
    `\\b(${OTHER_LANGUAGES})\\s+(language\\s+)?(required|mandatory|a must)\\b`,
    `\\(${OTHER_LANGUAGES}\\)`,
  ].join("|"),
  "i"
);

export function requiresOtherLanguage(text) {
  return LANGUAGE_REQUIRED.test(text || "");
}

export function keep(job) {
  return (
    matchesLocation(job.location) &&
    matchesRole(job.title, job.company) &&
    !excludedByTitle(job.title) &&
    !requiresOtherLanguage(job.title)
  );
}
