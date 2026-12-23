// What is out there right now, without a database.
//
// Reads the boards, applies the same rules and score as the nightly scrape, and
// returns the roles worth reading in full. The nightly scrape remembers what it
// has seen; this does not, so `days` and `skip` say what counts as new.

import { checkPosting } from "./platforms/posting.js";
import { jobId } from "./filters.js";
import { brief } from "./headhunt.js";
import { companyKey, jobBoardOf } from "./jobboards.js";
import { assess } from "./scoring/fit.js";
import { extractFeatures, scoreRole } from "./scoring/headhunter.js";
import { hashText, hideDuplicates, normTitle, readBoards } from "./scrape.js";
import { MIN_AUTO, tooOld } from "./view.js";

const DAY = 86_400_000;

export async function discover({ boards, http, log = () => {}, skip = new Set(), days = null, min = MIN_AUTO, short = false, now = Date.now(), maxNew = 1500 }) {
  // A day of slack: boards publish their lists a few hours late.
  const since = days ? now - (days + 1) * DAY : null;
  const results = await readBoards(boards, http, { log, maxNew, since });
  const ok = results.filter((r) => r.outcome === "ok");

  const fresh = (j) => !since || (j.posted_at && Date.parse(j.posted_at) >= since);
  const jobs = ok.flatMap((r) => r.jobs).map((j) => ({ ...j, id: jobId(j.company, j.url), state: "open", text: j.description, first_seen: null }));
  // Judged before the filters below, so a role already known by the employer's
  // own link also hides its job board copy.
  const duplicates = hideDuplicates(jobs);

  const counts = { listed: ok.reduce((n, r) => n + r.fetched, 0), fitting: jobs.length, duplicates, known: 0, older: 0, too_old: 0, in_polish: 0, other_language: 0, only_in_poland: 0, low: 0 };
  const roles = [], poland_only = [];
  await Promise.all(jobs.map(async (j) => {
    if (j.gated_reason) return;
    if (skip.has(j.id) || skip.has(j.url)) { counts.known++; return; }
    if (tooOld(j, now)) { counts.too_old++; return; }
    if (!fresh(j)) { counts.older++; return; }
    const needsForm = /greenhouse\.io\//.test(j.url);
    if ((j.text || "").length < 400 || needsForm) {
      const c = await checkPosting(j.url, http);
      if ((c.text || "").length > (j.text || "").length) j.text = c.text;
      j.meta = { ...j.meta, ...c.meta };
      // The posting's own date can be older than the one on the board's list.
      if (c.posted_at) j.posted_at = c.posted_at;
      if (tooOld(j, now)) { counts.too_old++; return; }
    }
    if (!assess(j).usable) { counts.low++; return; }
    const f = extractFeatures(j.text, j.meta || {}), s = scoreRole(j, f);
    if (f.languages_required.length) { counts.other_language++; return; }
    if (f.polish_text) { counts.in_polish++; return; }
    if (f.eligibility.limit) { counts.only_in_poland++; poland_only.push({ company: j.company, title: j.title, url: j.url, says: f.eligibility.limit }); return; }
    if (s.total < min) { counts.low++; return; }
    const text = (j.text || "").slice(0, 9000);
    roles.push({
      id: j.id, company: j.company, title: j.title, url: j.url, apply_url: j.meta?.apply_url || null, via: jobBoardOf(j.url), location: j.location, posted_at: j.posted_at,
      score: s.total, score_basis: s.basis, score_parts: s.parts,
      permit: f.eligibility.permit || f.form?.permit || null, asks_location: f.form?.location || null, welcome: f.eligibility.welcome, contract: f.contract,
      text: short ? brief(text) : text, text_hash: j.text ? hashText(j.text) : null,
    });
  }));
  roles.sort((a, b) => b.score - a.score || a.company.localeCompare(b.company));
  // One line per title at an employer, the best-scored one. If any listing of a
  // role only takes people in Poland, so does the role.
  const seen = new Set(poland_only.map((r) => `${companyKey(r.company)}|${normTitle(r.title)}`));
  const unique = roles.filter((r) => { const k = `${companyKey(r.company)}|${normTitle(r.title)}`; return !seen.has(k) && seen.add(k); });
  counts.duplicates += roles.length - unique.length;
  return {
    generated_at: new Date(now).toISOString(), min, days,
    boards: { read: results.length, ok: ok.length, failed: results.filter((r) => r.outcome !== "ok").map((r) => ({ board: r.key, detail: r.detail })) },
    counts, roles: unique, poland_only,
  };
}
