// Which employers are read, and how often.
//
//   core  read every night: financial services, payments, consulting, and firms
//         whose roles have actually reached the shortlist
//   wide  read one night in four: employers with Poland offices in industries
//         far from his record (pharma, manufacturing, games ...)
//
// The old build read all 169 every night. 54 of those are on Workday, where most
// employers' sites answer HTTP 429 (too many requests) to this scraper, Citi,
// PwC and State Street among them. `pipeline status` lists which ones and since
// when. Core is read first, so a run cut short costs the others.
//
// Every entry was read successfully by its platform reader before it was added.
// To add one: `pipeline probe --candidates` tries src/candidates.js and says
// which work; move those here.

import { JOB_BOARDS } from "./jobboards.js";

export const BOARDS = [
  // Job boards, many employers each. See jobboards.js.
  ...JOB_BOARDS,
  // greenhouse
  { name: "Capco", platform: "greenhouse", tier: "core", slug: "capco" },
  { name: "Xebia", platform: "greenhouse", tier: "core", slug: "xebiacee" },
  { name: "VML Enterprise Solutions", platform: "greenhouse", tier: "wide", slug: "vmlenterprisesolutions" },
  { name: "Wise", platform: "greenhouse", tier: "core", slug: "wise" },
  { name: "HelloFresh", platform: "greenhouse", tier: "wide", slug: "hellofresh" },
  { name: "Stripe", platform: "greenhouse", tier: "core", slug: "stripe" },
  { name: "Adyen", platform: "greenhouse", tier: "core", slug: "adyen" },
  { name: "Datadog", platform: "greenhouse", tier: "wide", slug: "datadog" },
  { name: "Duco", platform: "greenhouse", tier: "core", slug: "duco" },
  { name: "Asana", platform: "greenhouse", tier: "wide", slug: "asana" },
  { name: "Flix", platform: "greenhouse", tier: "core", slug: "flix" },
  { name: "Fluxon", platform: "greenhouse", tier: "wide", slug: "fluxon" },
  { name: "N-iX", platform: "greenhouse", tier: "wide", slug: "nix" },
  { name: "OKX", platform: "greenhouse", tier: "core", slug: "okx" },
  { name: "project44", platform: "greenhouse", tier: "wide", slug: "project44" },
  { name: "Verkada", platform: "greenhouse", tier: "wide", slug: "verkada" },
  { name: "Altman Solon", platform: "greenhouse", tier: "core", slug: "altmansolonuslp" },
  { name: "Cognism", platform: "greenhouse", tier: "wide", slug: "cognism" },
  { name: "Iterative Health", platform: "greenhouse", tier: "wide", slug: "iterativehealth" },
  { name: "mthree", platform: "greenhouse", tier: "wide", slug: "mthree" },
  { name: "Scandit", platform: "greenhouse", tier: "wide", slug: "scandit" },
  { name: "Verifone", platform: "greenhouse", tier: "core", slug: "verifone" },
  // ashby
  { name: "Zowie", platform: "ashby", tier: "wide", slug: "zowie" },
  { name: "CreatorIQ", platform: "ashby", tier: "wide", slug: "creatoriq" },
  { name: "Kraken", platform: "ashby", tier: "core", slug: "kraken.com" },
  { name: "Neurons Lab", platform: "ashby", tier: "core", slug: "neurons-lab.com" },
  { name: "Patrianna", platform: "ashby", tier: "wide", slug: "patrianna" },
  // smartrecruiters
  { name: "InPost", platform: "smartrecruiters", tier: "core", slug: "inpost" },
  { name: "Endava", platform: "smartrecruiters", tier: "core", slug: "endava" },
  { name: "Delivery Hero", platform: "smartrecruiters", tier: "wide", slug: "deliveryhero" },
  { name: "Allegro", platform: "smartrecruiters", tier: "core", slug: "allegro" },
  { name: "Evolution", platform: "smartrecruiters", tier: "wide", slug: "evolution" },
  { name: "Gcore", platform: "smartrecruiters", tier: "wide", slug: "gcore" },
  { name: "Gerresheimer", platform: "smartrecruiters", tier: "wide", slug: "gerresheimer" },
  { name: "Infinity Quest", platform: "smartrecruiters", tier: "wide", slug: "infinityquest" },
  { name: "NielsenIQ", platform: "smartrecruiters", tier: "wide", slug: "nielseniq" },
  { name: "SGS", platform: "smartrecruiters", tier: "wide", slug: "sgs" },
  { name: "Software Mind", platform: "smartrecruiters", tier: "core", slug: "softwaremind" },
  { name: "Wabtec", platform: "smartrecruiters", tier: "wide", slug: "wabtec" },
  { name: "Bosch", platform: "smartrecruiters", tier: "wide", slug: "BoschGroup" },
  { name: "EcoVadis", platform: "smartrecruiters", tier: "core", slug: "ecovadis" },
  { name: "Salomon (Amer Sports)", platform: "smartrecruiters", tier: "wide", slug: "Salomon" },
  // workday
  { name: "Accenture", platform: "workday", tier: "core", host: "accenture.wd103.myworkdayjobs.com", tenant: "accenture", site: "AccentureCareers" },
  { name: "PwC", platform: "workday", tier: "core", host: "pwc.wd3.myworkdayjobs.com", tenant: "pwc", site: "Global_Experienced_Careers" },
  { name: "Alcon", platform: "workday", tier: "wide", host: "alcon.wd5.myworkdayjobs.com", tenant: "alcon", site: "careers_alcon" },
  { name: "Amadeus", platform: "workday", tier: "wide", host: "amadeus.wd502.myworkdayjobs.com", tenant: "amadeus", site: "jobs" },
  { name: "BeOne Medicines", platform: "workday", tier: "wide", host: "beigene.wd5.myworkdayjobs.com", tenant: "beigene", site: "BeiGene" },
  { name: "Bristol Myers Squibb", platform: "workday", tier: "wide", host: "bristolmyerssquibb.wd5.myworkdayjobs.com", tenant: "bristolmyerssquibb", site: "BMS" },
  { name: "C.H. Robinson", platform: "workday", tier: "wide", host: "chrobinson.wd5.myworkdayjobs.com", tenant: "chrobinson", site: "CHRobinson" },
  { name: "Carrier", platform: "workday", tier: "wide", host: "carrier.wd5.myworkdayjobs.com", tenant: "carrier", site: "jobs" },
  { name: "Citi", platform: "workday", tier: "core", host: "citi.wd5.myworkdayjobs.com", tenant: "citi", site: "2" },
  { name: "Concentrix", platform: "workday", tier: "wide", host: "cnx.wd1.myworkdayjobs.com", tenant: "cnx", site: "external_global" },
  { name: "Core Laboratories", platform: "workday", tier: "wide", host: "corelab.wd12.myworkdayjobs.com", tenant: "corelab", site: "CLB" },
  { name: "Covetrus", platform: "workday", tier: "wide", host: "covetrus.wd5.myworkdayjobs.com", tenant: "covetrus", site: "CovetrusCareers" },
  { name: "dentsu", platform: "workday", tier: "wide", host: "dentsuaegis.wd3.myworkdayjobs.com", tenant: "dentsuaegis", site: "DAN_GLOBAL" },
  { name: "Dover", platform: "workday", tier: "wide", host: "dover.wd103.myworkdayjobs.com", tenant: "dover", site: "Dover" },
  { name: "DS Smith", platform: "workday", tier: "wide", host: "dssmith.wd3.myworkdayjobs.com", tenant: "dssmith", site: "careers" },
  { name: "DXC Technology", platform: "workday", tier: "core", host: "dxctechnology.wd1.myworkdayjobs.com", tenant: "dxctechnology", site: "DXCJobs" },
  { name: "ESAB", platform: "workday", tier: "wide", host: "esab.wd5.myworkdayjobs.com", tenant: "esab", site: "esabcareers" },
  { name: "Flex (Anord Mardix)", platform: "workday", tier: "wide", host: "flextronics.wd1.myworkdayjobs.com", tenant: "flextronics", site: "Anord_Mardix_Careers" },
  { name: "Fresenius Medical Care", platform: "workday", tier: "wide", host: "freseniusmedicalcare.wd3.myworkdayjobs.com", tenant: "freseniusmedicalcare", site: "fme" },
  { name: "Galderma", platform: "workday", tier: "wide", host: "galderma.wd3.myworkdayjobs.com", tenant: "galderma", site: "External" },
  { name: "GE Vernova", platform: "workday", tier: "wide", host: "gevernova.wd5.myworkdayjobs.com", tenant: "gevernova", site: "Vernova_ExternalSite" },
  { name: "Global Payments (TSYS)", platform: "workday", tier: "core", host: "tsys.wd1.myworkdayjobs.com", tenant: "tsys", site: "TSYS" },
  { name: "Guidewire Software", platform: "workday", tier: "core", host: "wd5.myworkdaysite.com", tenant: "guidewire", site: "external", recruiting: true },
  { name: "Hitachi", platform: "workday", tier: "core", host: "hitachi.wd1.myworkdayjobs.com", tenant: "hitachi", site: "hitachi" },
  { name: "IQVIA", platform: "workday", tier: "wide", host: "iqvia.wd1.myworkdayjobs.com", tenant: "iqvia", site: "IQVIA" },
  { name: "Jabil", platform: "workday", tier: "wide", host: "jabil.wd5.myworkdayjobs.com", tenant: "jabil", site: "Jabil_Careers" },
  { name: "JLL", platform: "workday", tier: "core", host: "jll.wd1.myworkdayjobs.com", tenant: "jll", site: "jllcareers" },
  { name: "Johnson Controls", platform: "workday", tier: "wide", host: "jci.wd5.myworkdayjobs.com", tenant: "jci", site: "JCI" },
  { name: "Linklaters", platform: "workday", tier: "core", host: "linklaters.wd3.myworkdayjobs.com", tenant: "linklaters", site: "Linklaters" },
  { name: "LSEG", platform: "workday", tier: "core", host: "lseg.wd3.myworkdayjobs.com", tenant: "lseg", site: "Careers" },
  { name: "Marsh McLennan (Oliver Wyman)", platform: "workday", tier: "core", host: "mmc.wd1.myworkdayjobs.com", tenant: "mmc", site: "MMC" },
  { name: "Mondelēz International", platform: "workday", tier: "wide", host: "wd3.myworkdaysite.com", tenant: "mdlz", site: "External", recruiting: true },
  { name: "Motorola Solutions", platform: "workday", tier: "wide", host: "motorolasolutions.wd5.myworkdayjobs.com", tenant: "motorolasolutions", site: "Careers" },
  { name: "MSD", platform: "workday", tier: "wide", host: "msd.wd5.myworkdayjobs.com", tenant: "msd", site: "SearchJobs" },
  { name: "Nasdaq", platform: "workday", tier: "core", host: "nasdaq.wd1.myworkdayjobs.com", tenant: "nasdaq", site: "Global_External_Site" },
  { name: "PHINIA", platform: "workday", tier: "wide", host: "phinia.wd5.myworkdayjobs.com", tenant: "phinia", site: "PHINIA_Careers" },
  { name: "Polpharma", platform: "workday", tier: "wide", host: "polpharma.wd3.myworkdayjobs.com", tenant: "polpharma", site: "Polpharma" },
  { name: "QIAGEN", platform: "workday", tier: "wide", host: "qiagen.wd502.myworkdayjobs.com", tenant: "qiagen", site: "QIAGEN" },
  { name: "Relativity", platform: "workday", tier: "wide", host: "kcura.wd1.myworkdayjobs.com", tenant: "kcura", site: "External_Career_Site" },
  { name: "Remitly", platform: "workday", tier: "core", host: "remitly.wd5.myworkdayjobs.com", tenant: "remitly", site: "Remitly_Careers" },
  { name: "Rockwool", platform: "workday", tier: "wide", host: "rockwoolgroup.wd3.myworkdayjobs.com", tenant: "rockwoolgroup", site: "ROCKWOOL" },
  { name: "Sabre", platform: "workday", tier: "wide", host: "sabre.wd1.myworkdayjobs.com", tenant: "sabre", site: "SabreJobs" },
  { name: "SimCorp", platform: "workday", tier: "core", host: "simcorp.wd3.myworkdayjobs.com", tenant: "simcorp", site: "SimCorp_Jobs" },
  { name: "Smith+Nephew", platform: "workday", tier: "wide", host: "smithnephew.wd5.myworkdayjobs.com", tenant: "smithnephew", site: "External" },
  { name: "State Street", platform: "workday", tier: "core", host: "statestreet.wd1.myworkdayjobs.com", tenant: "statestreet", site: "Global" },
  { name: "The Coca-Cola Company", platform: "workday", tier: "wide", host: "coke.wd1.myworkdayjobs.com", tenant: "coke", site: "coca-cola-careers" },
  { name: "Thermo Fisher Scientific", platform: "workday", tier: "wide", host: "thermofisher.wd5.myworkdayjobs.com", tenant: "thermofisher", site: "ThermoFisherCareers" },
  { name: "Thomson Reuters", platform: "workday", tier: "core", host: "thomsonreuters.wd5.myworkdayjobs.com", tenant: "thomsonreuters", site: "External_Career_Site" },
  { name: "TransPerfect", platform: "workday", tier: "wide", host: "transperfect.wd5.myworkdayjobs.com", tenant: "transperfect", site: "transperfect" },
  { name: "U.S. Bank", platform: "workday", tier: "core", host: "usbank.wd1.myworkdayjobs.com", tenant: "usbank", site: "US_Bank_Careers" },
  { name: "Workday", platform: "workday", tier: "core", host: "workday.wd5.myworkdayjobs.com", tenant: "workday", site: "Workday" },
  { name: "Worldwide Clinical Trials", platform: "workday", tier: "wide", host: "worldwide.wd1.myworkdayjobs.com", tenant: "worldwide", site: "External" },
  { name: "Xylem", platform: "workday", tier: "wide", host: "xylem.wd5.myworkdayjobs.com", tenant: "xylem", site: "xylem-careers" },
  { name: "Zendesk", platform: "workday", tier: "wide", host: "zendesk.wd1.myworkdayjobs.com", tenant: "zendesk", site: "zendesk" },
  // bamboohr
  { name: "Array Marketing", platform: "bamboohr", tier: "wide", slug: "arraymarketing" },
  { name: "Coople", platform: "bamboohr", tier: "wide", slug: "coople" },
  { name: "Meniga", platform: "bamboohr", tier: "wide", slug: "meniga" },
  { name: "Tickmill", platform: "bamboohr", tier: "core", slug: "tickmill" },
  // breezy
  { name: "Cronos Europa", platform: "breezy", tier: "wide", slug: "cronoseuropa" },
  // cornerstone
  { name: "Bank Millennium", platform: "cornerstone", tier: "core", slug: "millenniumelearning", site: "2" },
  { name: "Simon-Kucher", platform: "cornerstone", tier: "core", slug: "simon-kucher", site: "6" },
  // jobvite
  { name: "AliveCor", platform: "jobvite", tier: "wide", slug: "alivecor" },
  { name: "Egnyte", platform: "jobvite", tier: "wide", slug: "egnyte" },
  // lever
  { name: "Adaptovate", platform: "lever", tier: "core", slug: "adaptovate", eu: true },
  { name: "SwingDev", platform: "lever", tier: "wide", slug: "swingdev" },
  { name: "Viseven", platform: "lever", tier: "wide", slug: "viseven" },
  { name: "XTB", platform: "lever", tier: "core", slug: "xtb", eu: true },
  // oracle
  { name: "BNY", platform: "oracle", tier: "core", host: "eofe.fa.us2.oraclecloud.com", site: "BNY" },
  { name: "DP World", platform: "oracle", tier: "wide", host: "ehpv.fa.em2.oraclecloud.com", site: "CX_1" },
  { name: "Euroclear", platform: "oracle", tier: "core", host: "don.fa.em2.oraclecloud.com", site: "CX_1003" },
  { name: "Honeywell", platform: "oracle", tier: "wide", host: "ibqbjb.fa.ocs.oraclecloud.com", site: "Honeywell" },
  { name: "Nexi", platform: "oracle", tier: "core", host: "fa-ewwx-saasfaprod1.fa.ocs.oraclecloud.com", site: "CX_1" },
  { name: "Nokia", platform: "oracle", tier: "wide", host: "fa-evmr-saasfaprod1.fa.ocs.oraclecloud.com", site: "CX_1" },
  { name: "Pearson", platform: "oracle", tier: "wide", host: "hccz.fa.em3.oraclecloud.com", site: "CX_2" },
  // phenom
  { name: "BCG", platform: "phenom", tier: "core", host: "careers.bcg.com", base: "https://careers.bcg.com/global/en" },
  { name: "Ardagh Group", platform: "phenom", tier: "wide", host: "jobs.ardaghgroup.com", base: "https://jobs.ardaghgroup.com/global/en" },
  { name: "Bureau Veritas", platform: "phenom", tier: "wide", host: "jobs.bureauveritas.com", base: "https://jobs.bureauveritas.com/gb/en" },
  { name: "GSK", platform: "phenom", tier: "wide", host: "jobs.gsk.com", base: "https://jobs.gsk.com/gb/en" },
  { name: "Kuehne+Nagel", platform: "phenom", tier: "wide", host: "jobs.kuehne-nagel.com", base: "https://jobs.kuehne-nagel.com/global/en" },
  { name: "Philips", platform: "phenom", tier: "wide", host: "www.careers.philips.com", base: "https://www.careers.philips.com/na/en" },
  { name: "Roche", platform: "phenom", tier: "core", host: "careers.roche.com", base: "https://careers.roche.com/global/en" },
  { name: "Zimmer Biomet", platform: "phenom", tier: "wide", host: "careers.zimmerbiomet.com", base: "https://careers.zimmerbiomet.com/us/en" },
  // pinpoint
  { name: "Infor", platform: "pinpoint", tier: "wide", slug: "infor" },
  // recruitee
  { name: "Addepto", platform: "recruitee", tier: "wide", slug: "addepto" },
  { name: "Huuuge Games", platform: "recruitee", tier: "wide", slug: "huuuge" },
  { name: "MGID", platform: "recruitee", tier: "wide", slug: "mgid" },
  { name: "SkyCell", platform: "recruitee", tier: "core", slug: "skycellag" },
  // successfactors
  { name: "EY", platform: "successfactors", tier: "core", host: "careers.ey.com", path: "/ey" },
  { name: "Alstom", platform: "successfactors", tier: "wide", host: "jobsearch.alstom.com" },
  { name: "GFT", platform: "successfactors", tier: "core", host: "jobs.gft.com" },
  { name: "Westinghouse Electric", platform: "successfactors", tier: "wide", host: "careers.westinghousenuclear.com" },
  // teamtailor
  { name: "3Shape", platform: "teamtailor", tier: "wide", slug: "3shape" },
  { name: "CodiLime", platform: "teamtailor", tier: "wide", slug: "codilime" },
  { name: "Directio", platform: "teamtailor", tier: "wide", slug: "directio" },
  { name: "IPF Digital", platform: "teamtailor", tier: "core", slug: "ipfdigital" },
  { name: "Mutares", platform: "teamtailor", tier: "core", slug: "mutares" },
  { name: "Onwelo", platform: "teamtailor", tier: "core", slug: "onwelo" },
  { name: "Volue", platform: "teamtailor", tier: "wide", slug: "volue" },
  { name: "Avenga", platform: "teamtailor", tier: "core", host: "career.avenga.com" },
  { name: "Evotym", platform: "teamtailor", tier: "wide", host: "careers.evotym.com" },
  { name: "IQM Quantum Computers", platform: "teamtailor", tier: "wide", slug: "iqm" },
  { name: "LumApps", platform: "teamtailor", tier: "wide", host: "job.lumapps.com" },
  { name: "Northmill Bank", platform: "teamtailor", tier: "core", slug: "northmill" },
  { name: "Reef Assistants", platform: "teamtailor", tier: "wide", slug: "reefassistants-careers" },
  { name: "Spyrosoft", platform: "teamtailor", tier: "core", host: "careers.spyro-soft.com" },
  { name: "TheWhiteam", platform: "teamtailor", tier: "wide", host: "careers.twtspain.com" },
  { name: "Wavin", platform: "teamtailor", tier: "wide", host: "careers.wavin.com" },
  // traffit
  { name: "Altkom Software", platform: "traffit", tier: "core", slug: "asc" },
  { name: "ambiscale", platform: "traffit", tier: "wide", slug: "ambiscale" },
  { name: "apreel", platform: "traffit", tier: "wide", slug: "apreel" },
  { name: "Emerge Soft", platform: "traffit", tier: "wide", slug: "emergesoft" },
  { name: "Go On Board", platform: "traffit", tier: "wide", slug: "goonboard" },
  { name: "IT Solution Factor", platform: "traffit", tier: "wide", slug: "itsf" },
  { name: "Jit Team", platform: "traffit", tier: "core", slug: "jit" },
  { name: "Kuchnia Vikinga", platform: "traffit", tier: "wide", slug: "kuchniavikinga" },
  { name: "Mindbox", platform: "traffit", tier: "core", slug: "mindboxgroup" },
  { name: "Neontri", platform: "traffit", tier: "core", slug: "neontri" },
  { name: "Polcode", platform: "traffit", tier: "wide", slug: "polcode" },
  { name: "Satisfly", platform: "traffit", tier: "wide", slug: "satisfly" },
  { name: "SeniorApp", platform: "traffit", tier: "wide", slug: "seniorapp" },
  { name: "Soflab Technology", platform: "traffit", tier: "core", slug: "soflab" },
  { name: "Transition Technologies MS", platform: "traffit", tier: "core", slug: "ttms" },
  { name: "VikingCo", platform: "traffit", tier: "wide", slug: "mobilevikings" },
  { name: "Xopero Software", platform: "traffit", tier: "wide", slug: "xoperosoftware" },
  // workable
  { name: "AI Acquisition", platform: "workable", tier: "wide", slug: "ai-acquisition" },
  { name: "Frontiers", platform: "workable", tier: "wide", slug: "frontiersmedia" },
  { name: "MMDSmart", platform: "workable", tier: "wide", slug: "mmdsmart-ltd" },
  { name: "Netguru", platform: "workable", tier: "core", slug: "netguru" },
  // Added on 29 December 2026: payments firms, scale-ups and consultancies with
  // people in Poland.
  { name: "Payhawk", platform: "greenhouse", tier: "core", slug: "payhawkio" },
  { name: "Bending Spoons", platform: "bendingspoons", tier: "core", host: "opportunities.bendingspoons.com" },
  { name: "Klarna", platform: "deel", tier: "core", slug: "klarna" },
  { name: "Deloitte", platform: "avature", tier: "core", host: "apply.deloittece.com", path: "/en_US/careers", query: "523=%5B5515%5D&523_format=1482&listFilterMode=1" },
  { name: "KPMG", platform: "erecruiter", tier: "core", cfg: "625d1337e8414c209287807af96b71bc" },
  { name: "BLIK", platform: "erecruiter", tier: "core", cfg: "cec2c33c472c42e294e9537aa29ed22a" },
  { name: "UNIQA", platform: "erecruiter", tier: "core", cfg: "9317759C7362495E83FF6AAE978438BB" },
  { name: "SumUp", platform: "greenhouse", tier: "core", slug: "sumup" },
  { name: "Affirm", platform: "greenhouse", tier: "core", slug: "affirm" },
  { name: "Ebury", platform: "greenhouse", tier: "core", slug: "ebury" },
  { name: "TransferGo", platform: "greenhouse", tier: "core", slug: "transfergo" },
  { name: "Payoneer", platform: "greenhouse", tier: "core", slug: "payoneer" },
  { name: "Wolt", platform: "greenhouse", tier: "core", slug: "wolt" },
  { name: "GitLab", platform: "greenhouse", tier: "wide", slug: "gitlab" },
  { name: "Elastic", platform: "greenhouse", tier: "wide", slug: "elastic" },
  { name: "Box", platform: "greenhouse", tier: "wide", slug: "boxinc" },
  { name: "MongoDB", platform: "greenhouse", tier: "wide", slug: "mongodb" },
  { name: "Dropbox", platform: "greenhouse", tier: "wide", slug: "dropbox" },
  { name: "Okta", platform: "greenhouse", tier: "wide", slug: "okta" },
  { name: "Capital.com", platform: "lever", tier: "core", slug: "capital" },
  { name: "OLX", platform: "lever", tier: "core", slug: "olx", eu: true },
  { name: "Palantir", platform: "lever", tier: "core", slug: "palantir" },
  { name: "Text (LiveChat)", platform: "lever", tier: "wide", slug: "text" },
  { name: "Mollie", platform: "ashby", tier: "core", slug: "mollie" },
  { name: "Moss", platform: "ashby", tier: "core", slug: "moss" },
  { name: "Paymentology", platform: "ashby", tier: "core", slug: "paymentology" },
  { name: "Checkout.com", platform: "ashby", tier: "core", slug: "checkout.com" },
  { name: "ElevenLabs", platform: "ashby", tier: "core", slug: "elevenlabs" },
  { name: "Nord Security", platform: "ashby", tier: "wide", slug: "nord-security" },
  { name: "Docplanner", platform: "ashby", tier: "core", slug: "docplanner" },
  { name: "ZnanyLekarz (Docplanner)", platform: "ashby", tier: "core", slug: "znanylekarz" },
  { name: "ICEYE", platform: "ashby", tier: "wide", slug: "iceye" },
  { name: "Snowflake", platform: "ashby", tier: "wide", slug: "snowflake" },
  { name: "Hostinger", platform: "ashby", tier: "wide", slug: "hostinger" },
  { name: "Oyster", platform: "ashby", tier: "wide", slug: "oyster" },
  { name: "Binance", platform: "smartrecruiters", tier: "core", slug: "binance" },
  { name: "Sportradar", platform: "smartrecruiters", tier: "wide", slug: "sportradar" },
  { name: "CD PROJEKT RED", platform: "smartrecruiters", tier: "wide", slug: "cdprojektred" },
  { name: "Spacelift", platform: "teamtailor", tier: "wide", slug: "spacelift" },
  { name: "Allianz", platform: "phenom", tier: "core", host: "careers.allianz.com", base: "https://careers.allianz.com/global/en" },
  { name: "Kearney", platform: "workday", tier: "core", host: "kearney.wd504.myworkdayjobs.com", tenant: "kearney", site: "External" },
];

export const boardKey = (b) => `${b.platform}:${b.name}`;

const WIDE_EVERY = 4;
function slot(key) {
  let h = 0;
  for (const c of key) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return h % WIDE_EVERY;
}

// Tonight's boards. A wide board's night is fixed by its name, so each one is
// read exactly once every four days and the load is spread evenly.
export function boardsFor(date = new Date(), { all = false, platform = null, name = null } = {}) {
  const day = Math.floor(date.getTime() / 86_400_000);
  const picked = BOARDS.filter((b) => {
    if (platform && b.platform !== platform) return false;
    if (name) return b.name.toLowerCase().includes(name.toLowerCase());
    return all || platform || b.tier === "core" || slot(boardKey(b)) === day % WIDE_EVERY;
  });
  // Core first, so if a platform cuts the run short it is the others that miss out.
  return picked.sort((a, b) => (b.tier === "core") - (a.tier === "core"));
}
