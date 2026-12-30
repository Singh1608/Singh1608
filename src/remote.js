// The store, reached through the site's /api/ingest instead of a database
// connection. Used by the scrape on GitHub, which has no database password.

import { AUDIENCE } from "./ingest.js";
import { OPERATIONS } from "./store.js";

// GitHub's tokens last a few minutes and a scrape lasts longer, so it asks for
// a new one as it goes.
const TOKEN_MS = 3 * 60_000;
// A request and an answer each have to fit in 4.5 MB, and a posting is up to 20 KB.
const PAGE = 50, CHUNK = 50;
// Repeating one of these would store something twice.
const ONCE = new Set(["startRun", "addScores", "saveBoardResults"]);

export function remoteStore({ url, tokenUrl, tokenKey, fetch: fetchFn = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), page = PAGE }) {
  let token = null, tokenAt = 0;
  async function bearer() {
    if (token && Date.now() - tokenAt < TOKEN_MS) return token;
    const res = await fetchFn(`${tokenUrl}&audience=${encodeURIComponent(AUDIENCE)}`, { headers: { authorization: `Bearer ${tokenKey}` }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`GitHub did not give this job a token (HTTP ${res.status})`);
    token = (await res.json()).value;
    tokenAt = Date.now();
    return token;
  }
  async function call(op, args) {
    for (let attempt = 1; ; attempt++) {
      let problem;
      try {
        const res = await fetchFn(`${url}/api/ingest`, {
          method: "POST", signal: AbortSignal.timeout(65_000),
          headers: { "content-type": "application/json", authorization: `Bearer ${await bearer()}` },
          body: JSON.stringify({ op, args }),
        });
        if (res.ok) return (await res.json()).result;
        const detail = await res.json().then((b) => b.error, () => null);
        problem = new Error(`saving to the site failed at ${op}: HTTP ${res.status}${detail ? `, ${detail}` : ""}`);
        if (res.status < 500) throw Object.assign(problem, { final: true });
      } catch (err) { problem = err; }
      if (problem.final || ONCE.has(op) || attempt >= 4) throw problem;
      await sleep(3000 * attempt);
    }
  }
  const store = Object.fromEntries(OPERATIONS.map((op) => [op, (...args) => call(op, args)]));
  return {
    ...store,
    async loadJobs(opts = {}) {
      const all = [];
      for (let after = ""; ;) {
        const rows = await call("loadJobs", [{ ...opts, after, limit: page }]);
        all.push(...rows);
        if (rows.length < page) return all;
        after = rows.at(-1).id;
      }
    },
    latestScores: async () => new Map(await call("latestScores", [])),
    async saveJobs(jobs) {
      for (let i = 0; i < jobs.length; i += CHUNK) await call("saveJobs", [jobs.slice(i, i + CHUNK)]);
    },
    // Without the postings each board returned: those are megabytes, already
    // saved, and more than one request may carry.
    saveBoardResults: (runId, results) => call("saveBoardResults", [runId, results.map(({ jobs, urls, others, ...r }) => r)]),
    async addScores(results, note = null) {
      const entries = Object.entries(results || {});
      const total = { saved: 0, rejected: [], total: 0 };
      for (let i = 0; i < entries.length; i += CHUNK) {
        const r = await call("addScores", [Object.fromEntries(entries.slice(i, i + CHUNK)), note]);
        total.saved += r.saved; total.rejected.push(...r.rejected); total.total = r.total;
      }
      return total;
    },
  };
}
