// Employers worth adding that have not been confirmed yet. Nothing here is read
// at night. `pipeline probe --candidates` tries each one; the ones that answer
// with Poland roles move to boards.js.
//
// Tried on 23 December 2026 and left out: KPMG, Deloitte CE, Revolut, Klarna and
// Payhawk are not at the address guessed; Visa, Sii, Standard Chartered, N26,
// SumUp and Airwallex answered but had no matching Poland roles. The Workday
// ones below were refused with HTTP 429, so they are still unknown.
//
// Chosen because the old list missed them: banks, payment firms and consultancies
// with offices in Poland. The addresses are best guesses until probed.

const wd = (name, tenant, dc, site) => ({ name, platform: "workday", host: `${tenant}.${dc}.myworkdayjobs.com`, tenant, site });

export const CANDIDATES = [
  { name: "Payhawk", platform: "greenhouse", slug: "payhawkio" },
  { name: "Bending Spoons", platform: "bendingspoons", host: "opportunities.bendingspoons.com" },
  { name: "Klarna", platform: "deel", slug: "klarna" },
  { name: "Deloitte", platform: "avature", host: "apply.deloittece.com", path: "/en_US/careers", query: "523=%5B5515%5D&523_format=1482&listFilterMode=1" },
  { name: "KPMG", platform: "erecruiter", cfg: "625d1337e8414c209287807af96b71bc" },
  { name: "BLIK", platform: "erecruiter", cfg: "cec2c33c472c42e294e9537aa29ed22a" },
  { name: "UNIQA", platform: "erecruiter", cfg: "9317759C7362495E83FF6AAE978438BB" },
  { name: "SumUp", platform: "greenhouse", slug: "sumup" },
  { name: "Affirm", platform: "greenhouse", slug: "affirm" },
  { name: "Ebury", platform: "greenhouse", slug: "ebury" },
  { name: "TransferGo", platform: "greenhouse", slug: "transfergo" },
  { name: "Payoneer", platform: "greenhouse", slug: "payoneer" },
  { name: "Wolt", platform: "greenhouse", slug: "wolt" },
  { name: "GitLab", platform: "greenhouse", slug: "gitlab" },
  { name: "Elastic", platform: "greenhouse", slug: "elastic" },
  { name: "Box", platform: "greenhouse", slug: "boxinc" },
  { name: "MongoDB", platform: "greenhouse", slug: "mongodb" },
  { name: "Dropbox", platform: "greenhouse", slug: "dropbox" },
  { name: "Okta", platform: "greenhouse", slug: "okta" },
  { name: "Capital.com", platform: "lever", slug: "capital" },
  { name: "OLX", platform: "lever", slug: "olx", eu: true },
  { name: "Palantir", platform: "lever", slug: "palantir" },
  { name: "Text (LiveChat)", platform: "lever", slug: "text" },
  { name: "Mollie", platform: "ashby", slug: "mollie" },
  { name: "Moss", platform: "ashby", slug: "moss" },
  { name: "Paymentology", platform: "ashby", slug: "paymentology" },
  { name: "Checkout.com", platform: "ashby", slug: "checkout.com" },
  { name: "ElevenLabs", platform: "ashby", slug: "elevenlabs" },
  { name: "Nord Security", platform: "ashby", slug: "nord-security" },
  { name: "Docplanner", platform: "ashby", slug: "docplanner" },
  { name: "ZnanyLekarz (Docplanner)", platform: "ashby", slug: "znanylekarz" },
  { name: "ICEYE", platform: "ashby", slug: "iceye" },
  { name: "Snowflake", platform: "ashby", slug: "snowflake" },
  { name: "Hostinger", platform: "ashby", slug: "hostinger" },
  { name: "Oyster", platform: "ashby", slug: "oyster" },
  { name: "Binance", platform: "smartrecruiters", slug: "binance" },
  { name: "Sportradar", platform: "smartrecruiters", slug: "sportradar" },
  { name: "CD PROJEKT RED", platform: "smartrecruiters", slug: "cdprojektred" },
  { name: "Spacelift", platform: "teamtailor", slug: "spacelift" },
  { name: "Standard Chartered", platform: "successfactors", host: "jobs.standardchartered.com" },
  { name: "Worldline", platform: "successfactors", host: "jobs.worldline.com" },
  { name: "Allianz", platform: "phenom", host: "careers.allianz.com", base: "https://careers.allianz.com/global/en" },
  { name: "ING", platform: "phenom", host: "careers.ing.com", base: "https://careers.ing.com/en" },
  wd("Kearney", "kearney", "wd504", "External"),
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
  wd("Alvarez & Marsal", "alvarezandmarsal", "wd1", "alvarezandmarsal"),
];
