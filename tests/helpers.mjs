import { PGlite } from "@electric-sql/pglite";
import { migrate } from "../src/db.js";
import { createHttp } from "../src/http.js";

export async function testDb() {
  const pg = new PGlite();
  const db = { query: (sql, params) => pg.query(sql, params), close: () => pg.close() };
  await migrate(db);
  return db;
}

// routes: { "url or prefix*": body | { status, body, url, headers } | fn(url, opts) }
export function fakeNet(routes, opts = {}) {
  const calls = [];
  const fetchFn = async (url, init = {}) => {
    url = String(url);
    calls.push({ url, init });
    const key = Object.keys(routes).find((k) => (k.endsWith("*") ? url.startsWith(k.slice(0, -1)) : k === url));
    let r = key === undefined ? { status: 404, body: "" } : routes[key];
    if (typeof r === "function") r = await r(url, init);
    if (r instanceof Error) throw r;
    const wrapped = r && typeof r === "object" && !Array.isArray(r) && ("status" in r || "body" in r) ? r : { body: r };
    const status = wrapped.status ?? 200;
    return {
      ok: status >= 200 && status < 300, status, url: wrapped.url || url,
      headers: { get: (h) => wrapped.headers?.[h.toLowerCase()] ?? null },
      text: async () => (typeof wrapped.body === "string" ? wrapped.body : JSON.stringify(wrapped.body ?? "")),
    };
  };
  let clock = 0;
  const http = createHttp({ fetch: fetchFn, sleep: async (ms) => { clock += ms; }, now: () => clock, ...opts });
  return { http, calls, fetch: fetchFn, elapsed: () => clock };
}

// Long enough to count as a real posting.
export const posting = (extra = "") => `Business Analyst for a banking transformation programme. ${extra} ` +
  "You will run process mapping workshops, write business requirements, support UAT and report to the PMO. ".repeat(6) +
  "Requirements: 3-5 years of experience in financial services consulting, stakeholder management and process improvement. Hybrid work in Warsaw.";

export function call(handler, { method = "GET", query = {}, body, key } = {}) {
  return new Promise((resolve, reject) => {
    const res = {
      code: 200, headers: {},
      setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      status(c) { this.code = c; return this; },
      json(b) { resolve({ code: this.code, body: b, headers: this.headers }); return this; },
      end() { resolve({ code: this.code, body: null, headers: this.headers }); },
    };
    Promise.resolve(handler({ method, query, body, headers: key ? { authorization: `Bearer ${key}` } : {} }, res)).catch(reject);
  });
}
