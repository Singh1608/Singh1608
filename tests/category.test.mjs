// Role categories: the title classifier.
import { CATEGORIES, categorize } from "../src/scoring/category.js";

let n = 0;
let failed = 0;
function check(label, ok, detail = "") {
  n++;
  if (!ok) failed++;
  console.log(`${n}. ${label.padEnd(58)} ${detail} ${ok ? "PASS" : "FAIL"}`);
}

// --- classifier, on titles the live feed has actually carried ---------------
const CASES = [
  ["Strategy Consultant — Operating Model & Organizational Design", "strategy"],
  ["Team Member — Strategy&, Warsaw", "strategy"],
  ["Business Transformation Consultant, Warsaw", "transformation"],
  ["Business Analyst – Target Operating Model", "transformation"],
  ["Lead Operational Excellence Specialist, Warsaw", "transformation"],
  ["(Senior) Consultant | Finance Transformation", "finance"],
  ["Business Analyst — Product Control", "finance"],
  ["Business Analyst - Market Risk", "risk"],
  ["Credit Risk Management Consultant with German", "risk"],
  ["Consulting Manager | Financial Crime and Managed Services Technology", "risk"],
  ["M&A Strategy Analyst / Consultant — Accenture Strategy", "deals"],
  ["Business Analyst — Payments", "ba"],
  ["Senior Business Analyst", "ba"],
  ["Lead PMO", "pmo"],
  ["PMO Non-Financial Risk (She/He/They)", "pmo"],
  ["Project Manager (Banking)", "pmo"],
  ["Senior AI Consultant – AI Transformation & Delivery", "tech"],
  ["Technology Strategy & Transformation Consultant", "tech"],
  ["Business IT Consultant – Financial Services / Insurance Team", "tech"],
  ["Data Business Analyst – GCP / Hadoop", "tech"],
  ["Associate or Consultant, Warsaw", "other"],
  // Widened after the first live run left 52 of 198 roles under "other".
  ["Business Consultant", "strategy"],
  ["Chief of Staff / COO", "strategy"],
  ["Senior Consultant - Capital Markets", "finance"],
  ["Controllership Senior Associate II, EMEA REMS", "finance"],
  ["Alpha Middle Office Expert, hybrid, Senior Associate", "finance"],
  ["Continuous Improvement Specialist", "transformation"],
  ["Procurement Reinvention Consultant", "transformation"],
  ["CRM Management Consultant- Dynamics 365 –(GN SONG)", "tech"],
  ["Senior ITX Integration Specialist Consultant", "tech"],
  ["Senior .NET Consultant", "tech"],
];
const wrong = CASES.filter(([t, want]) => categorize(t) !== want)
  .map(([t, want]) => `${t} -> ${categorize(t)} (want ${want})`);
check("classifier sorts real titles", wrong.length === 0, wrong.join("; "));
check("'Financial Services' is not finance work", categorize("Business IT Consultant – Financial Services") !== "finance");
check("empty title is other", categorize("") === "other" && categorize(undefined) === "other");

console.log(failed ? `${failed} FAILED` : `all ${n} passed`);
process.exitCode = failed ? 1 : 0;
