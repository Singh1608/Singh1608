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
];

// Matched on whole words, unlike ROLE_KEYWORDS above. The asymmetry is
// deliberate and load-bearing: a missed match costs one absent role, but a
// wrong exclusion silently deletes a real one. "intern" must not kill
// "Internal Consultant", and "head" must not kill "Headcount Planning".
const EXCLUDE_TITLE_KEYWORDS = [
  "senior manager", "engagement manager", "head", "director", "vp",
  "vice president", "partner", "principal", "executive", "president",
  "intern", "internship", "trainee", "apprentice", "junior",
  "graduate programme", "graduate program", "working student", "entry level",
  "praktykant", "staz",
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

export function matchesRole(title) {
  const t = (title || "").toLowerCase();
  return ROLE_KEYWORDS.some((k) => t.includes(k));
}

export function excludedByTitle(title) {
  const t = (title || "").toLowerCase();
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
    matchesRole(job.title) &&
    !excludedByTitle(job.title) &&
    !requiresOtherLanguage(job.title)
  );
}
