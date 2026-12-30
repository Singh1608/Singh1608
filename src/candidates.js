// Employers worth adding that have not been confirmed yet. Nothing here is read
// at night. `pipeline probe --candidates` tries each one; the ones that answer
// with Poland roles move to boards.js.
//
// Left out, as of 29 December 2026:
//   Revolut: its careers site answers with a bot check, and it advertises on none
//     of the job boards read here.
//   ING, Standard Chartered, Worldline: their sites answered, but not with a list
//     one of the readers understands.
//   N26, Airwallex, Visa, Sii, Alvarez & Marsal and about 90 other payments firms
//     and scale-ups: read, with no roles in Poland.
// The Workday ones below were refused with HTTP 429 on both days they were tried.
//
// Chosen because the old list missed them: banks, payment firms and consultancies
// with offices in Poland. The addresses are best guesses until probed.

const wd = (name, tenant, dc, site) => ({ name, platform: "workday", host: `${tenant}.${dc}.myworkdayjobs.com`, tenant, site });

export const CANDIDATES = [
  wd("Erste Bank Polska", "erstebp", "wd502", "Kariera"),
  wd("Synechron", "synechron", "wd1", "SynechronCareers"),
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
];
