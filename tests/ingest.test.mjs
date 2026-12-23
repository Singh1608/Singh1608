import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { forgetKeys, perform, refusal } from "../src/ingest.js";
import { remoteStore } from "../src/remote.js";
import { scrape } from "../src/scrape.js";
import { loadJobs, localStore, OPERATIONS, saveJobs, track } from "../src/store.js";
import { fakeNet, posting, testDb } from "./helpers.mjs";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const other = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
const BRANCH = "refs/heads/claude/job-scraper-polish-companies-3n0xb0";
const good = () => ({
  iss: "https://token.actions.githubusercontent.com", aud: "poland-role-pipeline", repository_id: "353041203", ref: BRANCH,
  workflow_ref: `Singh1608/Singh1608/.github/workflows/pipeline.yml@${BRANCH}`, event_name: "schedule",
  nbf: Date.now() / 1000 - 10, exp: Date.now() / 1000 + 300,
});
const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
const token = (claims = {}, { key = privateKey, head = {} } = {}) => {
  const body = `${b64({ alg: "RS256", kid: "k1", ...head })}.${b64({ ...good(), ...claims })}`;
  return `${body}.${sign("RSA-SHA256", Buffer.from(body), key).toString("base64url")}`;
};
const jwks = async () => ({ ok: true, json: async () => ({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "k1" }] }) });

test("only this repository's own scrape job is let in", async () => {
  forgetKeys();
  const no = (claims, opts) => refusal(token(claims, opts), { fetch: jwks });
  assert.equal(await no(), null);
  assert.equal(await no({ event_name: "workflow_dispatch" }), null);
  assert.match(await no({ repository_id: "1" }), /repository/);
  assert.match(await no({ repository_id: undefined }), /repository/);
  assert.match(await no({ ref: "refs/heads/other", workflow_ref: "Singh1608/Singh1608/.github/workflows/pipeline.yml@refs/heads/other" }), /branch/);
  assert.match(await no({ workflow_ref: `Singh1608/Singh1608/.github/workflows/evil.yml@${BRANCH}` }), /workflow/);
  assert.match(await no({ event_name: "pull_request" }), /kind of run/);
  assert.match(await no({ aud: "https://github.com/Singh1608" }), /audience/);
  assert.match(await no({ iss: "https://example.com" }), /issuer/);
  assert.match(await no({ exp: Date.now() / 1000 - 120 }), /expired/);
  assert.match(await no({ exp: undefined }), /expired/);
  assert.match(await no({}, { key: other }), /signature/);
  assert.match(await no({}, { head: { alg: "none" } }), /type/);
  assert.match(await no({}, { head: { alg: "HS256" } }), /type/);
  assert.match(await no({}, { head: { kid: "k2" } }), /key/);
  const [h, , s] = token().split(".");
  assert.match(await refusal(`${h}.${b64({ ...good(), event_name: "workflow_dispatch" })}.${s}`, { fetch: jwks }), /signature/);
  for (const junk of ["", undefined, "a.b", "a.b.c"]) assert.ok(await refusal(junk, { fetch: jwks }));
});

test("a caller can only name a listed operation", async () => {
  const db = await testDb();
  for (const op of ["query", "loadTracking", "constructor", "__proto__", "toString", undefined, 1]) assert.equal(await perform(db, { op, args: [] }), null);
  assert.equal(await perform(db, null), null);
  assert.equal(await perform(db, { op: "hasJobs", args: "x" }), null);
  assert.deepEqual(await perform(db, { op: "hasJobs" }), { result: false });
  assert.ok(!OPERATIONS.includes("loadTracking"));
});

// The site and GitHub's token service, joined in memory.
function site(db, { fail = [] } = {}) {
  const seen = [];
  const fetchFn = async (url, init = {}) => {
    const reply = (status, body) => ({ ok: status < 300, status, json: async () => JSON.parse(JSON.stringify(body)) });
    if (url.startsWith("https://gh/")) { seen.push("token"); return reply(200, { value: "t" }); }
    const body = JSON.parse(init.body);
    seen.push(body.op);
    if (body.op === "saveBoardResults") assert.ok(!init.body.includes("process mapping"), "board results carry no posting text");
    if (fail[0]?.op === body.op) return reply(fail.shift().status, { error: "no" });
    return reply(200, await perform(db, body));
  };
  return { seen, store: remoteStore({ url: "https://site", tokenUrl: "https://gh/t?x=1", tokenKey: "k", fetch: fetchFn, sleep: async () => {}, page: 2 }) };
}

test("a scrape through the site stores the same as one on the database", async () => {
  const GH = "https://boards-api.greenhouse.io/v1/boards/capco/jobs?content=true";
  const board = { name: "Capco", platform: "greenhouse", tier: "core", slug: "capco" };
  const jobs = [1, 2, 3, 4, 5].map((id) => ({ id, title: `Business Analyst ${id}`, location: { name: "Warsaw, Poland" }, absolute_url: `https://job-boards.greenhouse.io/capco/jobs/${id}`, content: posting(String(id)), first_published: "2026-12-20T00:00:00Z" }));
  const opts = () => ({ http: fakeNet({ [GH]: { body: { jobs } } }).http, boards: [board], now: () => new Date("2026-12-23T01:00:00Z") });
  const direct = await testDb(), far = await testDb();
  const { store, seen } = site(far);
  for (let night = 0; night < 2; night++) {
    const a = await scrape({ db: direct, ...opts() });
    const b = await scrape({ store, ...opts() });
    assert.equal(b.jobs_total, 5);
    assert.deepEqual(b.states, a.states);
  }
  assert.deepEqual(await loadJobs(far, { withText: true }), await loadJobs(direct, { withText: true }));
  const boards = async (db) => (await db.query("select run_id, board, outcome, fetched, kept, complete from board_results order by run_id")).rows;
  assert.deepEqual(await boards(far), await boards(direct));
  assert.equal((await boards(far)).length, 2);
  assert.ok(seen.filter((op) => op === "loadJobs").length >= 4, "reads in pages");
  assert.equal(seen.filter((op) => op === "token").length, 1);
});

test("a short outage is retried, but nothing is stored twice", async () => {
  const db = await testDb();
  await saveJobs(db, [{ id: "a", company: "C", title: "T", url: "https://x/a" }]);
  await track(db, "a", { status: "applied", note: "private" });
  let s = site(db, { fail: [{ op: "hasJobs", status: 503 }] });
  assert.equal(await s.store.hasJobs(), true);
  assert.deepEqual(await s.store.trackedIds(), ["a"]);
  s = site(db, { fail: [{ op: "startRun", status: 503 }] });
  await assert.rejects(s.store.startRun("scrape"), /startRun: HTTP 503/);
  assert.equal(s.seen.filter((x) => x === "startRun").length, 1);
  s = site(db, { fail: [{ op: "hasJobs", status: 401 }] });
  await assert.rejects(s.store.hasJobs(), /401/);
  assert.equal(s.seen.filter((x) => x === "hasJobs").length, 1);
  assert.deepEqual(Object.keys(localStore(db)), OPERATIONS);
});
