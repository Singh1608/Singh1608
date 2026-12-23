// Employers worth adding that have not been confirmed yet. Nothing here is read
// at night. `pipeline probe --candidates` tries each one; the ones that answer
// with Poland roles move to boards.js.
//
// Tried on 23 December 2026 and left out: KPMG, Deloitte CE, Revolut, Klarna and
// Payhawk are not at the address guessed; Visa, Sii, Standard Chartered, N26,
// SumUp and Airwallex answered but had no matching Poland roles. The Workday
// ones below were refused for asking too often, so they are still unknown.
//
// Chosen because the old list missed them: banks, payment firms and consultancies
// with offices in Poland. The addresses are best guesses until probed.

const wd = (name, tenant, dc, site) => ({ name, platform: "workday", host: `${tenant}.${dc}.myworkdayjobs.com`, tenant, site });

export const CANDIDATES = [
  wd("Mastercard", "mastercard", "wd1", "CorporateCareers"),
  wd("Santander", "santander", "wd3", "SantanderCareers"),
  wd("Deutsche Bank", "db", "wd3", "DBWebsite"),
  wd("Northern Trust", "ntrs", "wd1", "northerntrust"),
  wd("BlackRock", "blackrock", "wd1", "BlackRock_Professional"),
  wd("Aon", "aon", "wd1", "external"),
  wd("FIS", "fis", "wd5", "SearchJobs"),
  wd("Fiserv", "fiserv", "wd5", "EXT"),
  wd("Swiss Re", "swissre", "wd103", "SwissRe"),
  wd("Franklin Templeton", "franklintempleton", "wd5", "Primary-External-1"),
  wd("Alvarez & Marsal", "alvarezandmarsal", "wd1", "alvarezandmarsal"),
];
