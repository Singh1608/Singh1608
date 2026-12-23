// Who a posting will accept. Every sentence here is from a real posting or
// application form, read on 23 December 2026.
import test from "node:test";
import assert from "node:assert/strict";
import { contractOf, eligibility, formQuestions, writtenInPolish } from "../src/scoring/eligibility.js";
import { extractFeatures, scoreRole } from "../src/scoring/headhunter.js";
import { buildView } from "../src/view.js";
import { posting } from "./helpers.mjs";

const limit = (s) => eligibility(s).limit, permit = (s) => eligibility(s).permit, welcome = (s) => eligibility(s).welcome;

test("only takes people already in Poland", () => {
  for (const s of [
    "* We are looking for Poland based candidate.",
    "We are looking for Poland-based candidates.",
    "*We are looking for Poland based candidate.",
    "We are looking for candidates based in Poland.",
    "Location : open for contractors based in Poland",
    "Candidates must be based in Poland",
    "Location: Fully remote - you must be based in Poland",
    "Note: This position is fully remote and open to candidates based anywhere in Poland.",
    "Citizenship of an EU country and residence in Poland.",
    "Candidates must be citizens of an EU member state and reside in Poland.",
    "One of our clients, a Florida-based private equity firm specialising in the mid-market, asked us to help them find strong Poland-based Business Analysts.",
    "Location: Baltic States and Poland Citizen (remote)",
    "The positions are remote and suitable for candidates based in Lithuania, Latvia, Estonia, or Poland with EU nationality .",
    "This position is opened to candidates across Poland (home-based position).",
    "Miejsce zamieszkania - Warszawa/województwo Mazowieckie",
  ]) assert.ok(limit(s), s);
});

test("where the job is does not say where the applicant must be", () => {
  for (const s of [
    "This role is based in our Warsaw office with an office-centric hybrid schedule.",
    "This role is based in Poland, with potential locations including Gdańsk, Gdynia, or Warsaw.",
    "This role is hybrid and may require working from the office in Warsaw.",
    "We offer a Contract of Employment (UoP) for our employees in Poland.",
    "Our employees in Poland are employed under a contract of employment.",
    "This role can be performed fully remotely within Poland.",
    "100% remote (within Poland only) or in our office: Warszawa",
    "Please note that this job is a full-time position located in Poland, but the selection process will be conducted in English.",
    "is seeking a Poland-based AVP, Senior Data Enrichment and Economic Analyst.",
    "The Poland-based Data Enrichment and Analytics team is part of State Street Data Intelligence.",
    "We are the largest FinTech in Poland and a leader in Central and Eastern Europe.",
    "The client is based in the US.",
    "Most of our clients are based in the US, so work in the afternoon may sometimes be required.",
    "Work remotely from Poland.",
    "📍 Location: remote from Poland",
    "This full-time and permanent position is based in Poland (remote) and offers regional coverage, allowing you to make a significant impact.",
    "The Krakow-based team is part of a small IT department of around 70 people located in London, India and Poland.",
    "You will work in an international team based across Sweden, Finland, Estonia and Poland, ensuring regulatory compliance.",
  ]) assert.equal(limit(s), null, s);
});

test("a question is not a ban, and the quote keeps the words that matter", () => {
  assert.equal(limit("Are you currently based in Poland?"), null);
  assert.match(limit(`${"Modules and collaboration model based on a service agreement ".repeat(5)} open for contractors based in Poland`), /contractors based in Poland/);
});

test("an offer to relocate reopens the door, a project abroad does not", () => {
  assert.equal(limit("If you are not located in, or able to relocate to Poland, your application cannot be considered."), null);
  assert.equal(limit("Candidates must be based in Poland or willing to relocate."), null);
  assert.equal(limit("We are open to candidates based anywhere within the UK, Poland, Spain, and Romania. Please note that if you are not located in, or able to relocate (without sponsorship) to these countries, we cannot consider you."), null);
  assert.ok(limit("We are looking for candidates based in Poland and willing to relocate to Qatar for the project."));
  assert.equal(limit("*We are looking for candidates willing to relocate to the Middle East - Qatar for the duration of the project."), null);
});

test("work permits and visas", () => {
  for (const s of [
    "Work from the European Union region and a work permit are required.",
    "The candidate should have an EU work permit, we do not offer visa for this position.",
    "we do not offer visa for this position.",
    "Only candidates with an existing legal right to work in Europe will be considered for this role.",
    "Legally authorized to work in Europe, remote full-time role",
    "Indero only accepts applicants who can legally work in Poland.",
    "Qualified candidates must be legally authorized to be employed in Poland or Hungary.",
    "You must have legal working rights in the country of your residence within the European region.",
    "This is a remote role open to candidates based in Europe.",
    "EU Work Permit",
    "To be able to work in Poland and the European Union on a full-time basis.",
  ]) assert.ok(permit(s), s);
  for (const s of [
    "Knowledge of Visa and Mastercard rules and requirements.",
    "building strong, trust-based relationships with clients, sponsors, and key internal stakeholders,",
    "Our client is a UK-based fintech and a principal member of both Visa and Mastercard.",
    "We are unable to sponsor or take over sponsorship of employment visas in the U.S.",
    "Eligibility to work in Europe:",
    "You may also be eligible for additional forms of compensation, including sales incentives.",
    "We do sponsor and take over sponsorship of employment visas for this role.",
  ]) assert.equal(permit(s), null, s);
  assert.ok(welcome("We do sponsor and take over sponsorship of employment visas for this role."));
  assert.ok(welcome("Visa sponsorship provided for the employee, spouse, and up to 2 children."));
  assert.equal(welcome("Relocation Package within Poland."), null);
  assert.equal(welcome("Business-driven relocation opportunities"), null);
});

test("application form questions are shown, not used to exclude", () => {
  const f = formQuestions(["First Name", "What is your current location?", "Do you require visa/residence sponsorship to be employed in Poland?"]);
  assert.match(f.location, /current location/);
  assert.match(f.permit, /sponsorship/);
  assert.match(formQuestions(["This is a Poland-based position. Are you currently based in Poland?"]).location, /currently based/);
  assert.deepEqual(formQuestions(["What are your salary expectations?"]), { location: null, permit: null });
});

test("a posting written in Polish", () => {
  assert.ok(writtenInPolish("Poszukujemy osoby, która będzie odpowiadać za współpracę z zespołem i prowadzenie projektów wdrożeniowych. ".repeat(4)));
  assert.ok(!writtenInPolish(`${posting()} GFT Poland Sp. z o.o. (90-118 Łódź, ul. Kilińskiego 66), Kraków, Wrocław, Gdańsk.`));
});

test("such a role is excluded even when it was scored APPLY, and says why", () => {
  const text = posting("*We are looking for Poland based candidate.");
  const job = { id: "a", company: "Capco", title: "Business Analyst (Banking)", url: "https://job-boards.greenhouse.io/capco/jobs/1", state: "open", features: extractFeatures(text) };
  assert.match(scoreRole(job, job.features).excluded, /only takes people already in Poland: "We are looking for Poland based candidate\."/);
  const [r] = buildView([job], new Map([["a", { score: 61, verdict: "APPLY" }]]));
  assert.equal(r.group, "excluded");
  // Another listing of the same role that leaves the sentence out goes with it;
  // a different role at the same employer does not.
  const rest = ["Business Analyst (Banking) (f/m/x)", "Business Analyst (Payments)"].map((title, i) => ({ ...job, id: `b${i}`, title, features: extractFeatures(posting()) }));
  const groups = Object.fromEntries(buildView([job, ...rest], new Map()).map((x) => [x.id, x.group]));
  assert.equal(groups.b0, "excluded");
  assert.notEqual(groups.b1, "excluded");
});

test("freelance or employed", () => {
  for (const s of ["Rate: 160 pln/h net + VAT, B2B", "Rate: up to 90 PLN/h (B2B)", "Salary: 450-600 PLN/day on B2B", "Budget: 200-220 pln/h + VAT/ B2B", "We offer a flexible collaboration model based on a B2B contract, with the opportunity", "B2B Cooperation via Antal"]) assert.equal(contractOf(s), "freelance", s);
  for (const s of ["Type of contract: Employment contract", "Contract of employment", "This full-time and permanent position is based in Poland"]) assert.equal(contractOf(s), "employment", s);
  assert.equal(contractOf("Experience in B2B SaaS and B2B e-commerce environments. Support B2B sales activities."), null);
  assert.equal(contractOf("Contract of employment or B2B contract"), "either");
  assert.equal(contractOf("", ["CONTRACTOR"]), "freelance");
  assert.equal(contractOf("", ["FULL_TIME"]), null, "full-time is hours, not a contract");
  assert.equal(contractOf("", ["FULL_TIME", "CONTRACTOR"]), "either");
  assert.equal(contractOf("", "UoP, B2B"), "either");
  assert.equal(contractOf("", "B2B"), "freelance");
  assert.equal(contractOf("", "Permanent"), "employment");
});
