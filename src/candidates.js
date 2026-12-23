// Employers worth adding that have not been confirmed yet. Nothing here is read
// at night. `pipeline probe --candidates` tries each one; the ones that answer
// with Poland roles move to boards.js.
//
// Chosen because the old list missed them: banks, payment firms and consultancies
// with offices in Poland. The addresses are best guesses until probed.

const wd = (name, tenant, dc, site) => ({ name, platform: "workday", host: `${tenant}.${dc}.myworkdayjobs.com`, tenant, site });

export const CANDIDATES = [
  { name: "EY", platform: "successfactors", host: "careers.ey.com", path: "/ey" },
  { name: "Standard Chartered", platform: "successfactors", host: "jobs.standardchartered.com" },
  { name: "KPMG", platform: "successfactors", host: "jobs.kpmg.pl" },
  { name: "Deloitte CE", platform: "successfactors", host: "jobs.deloittece.com" },
  { name: "BCG", platform: "phenom", host: "careers.bcg.com", base: "https://careers.bcg.com/global/en" },
  { name: "Visa", platform: "smartrecruiters", slug: "Visa" },
  { name: "Sii Poland", platform: "smartrecruiters", slug: "Sii" },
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
  { name: "Revolut", platform: "greenhouse", slug: "revolut" },
  { name: "N26", platform: "greenhouse", slug: "n26" },
  { name: "SumUp", platform: "greenhouse", slug: "sumup" },
  { name: "Klarna", platform: "greenhouse", slug: "klarna" },
  { name: "Payhawk", platform: "ashby", slug: "payhawk" },
  { name: "Airwallex", platform: "ashby", slug: "airwallex" },
];
