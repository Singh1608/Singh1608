// Which titles are kept. Real titles, most of them missed before 29 December 2026.
import test from "node:test";
import assert from "node:assert/strict";
import { matchesRole, excludedByTitle } from "../src/filters.js";
import { hideDuplicates } from "../src/scrape.js";

const kept = (title, company = "Acme") => matchesRole(title, company) && !excludedByTitle(title);

test("strategy and operations titles are kept however they are worded", () => {
  for (const t of ["Strategy & Operations Manager", "Strategy & Ops Associate", "Strategy and Ops Lead", "Operations Manager (Strategy)", "Strategic Operations Manager",
    "Strategy Manager", "Senior Strategy Associate", "Consumer Growth, Strategy Manager CEE", "BizOps Manager", "Strategic Initiatives Manager", "Office of the CEO",
    "Associate general manager, Warsaw", "Manager, Strategy & Planning",
    "Manager/Senior Manager | Value Creation and Strategy - FSI Sector | Advisory"]) assert.ok(kept(t), t);
});

test("strategy for something else is not", () => {
  for (const t of ["Content Strategy Manager", "Media Strategy Lead", "Strategic Account Manager", "Strategic Partnerships Manager", "Strategic Sourcing Specialist",
    "Data Strategy Manager", "Deployment Strategist", "Growth Manager", "Head of Strategy & Operations", "Senior Manager, Strategy"]) assert.ok(!kept(t), t);
});

test("a plain operations manager counts only at a bank, a payments firm or a consultancy", () => {
  assert.ok(kept("Operations Manager", "Revolut"));
  assert.ok(kept("Senior Operations Manager", "Capital.com"));
  assert.ok(!kept("Operations Manager", "InPost"));
  assert.ok(!kept("People Operations Manager", "Revolut"));
  assert.ok(!kept("Security Operations Manager", "Citi"));
});

test("two employers' eRecruiter forms are two roles, not copies", () => {
  const job = (id, company, web) => ({ id, company, title: `Analyst ${id}`, url: `https://justjoin.it/job-offer/${id}`, state: "open", gated_reason: null, first_seen: "2026-12-29", meta: { apply_url: `https://system.erecruiter.pl/FormTemplates/RecruitmentForm.aspx?WebID=${web}` } });
  const jobs = [job("a", "One", "111"), job("b", "Two", "222")];
  assert.equal(hideDuplicates(jobs), 0);
});

test("a Polish internship is an internship, accents or not", () => {
  assert.ok(excludedByTitle("Staż w zespole Business Process Solutions"));
  assert.ok(excludedByTitle("Praktyki - Consulting"));
});
