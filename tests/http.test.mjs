import test from "node:test";
import assert from "node:assert/strict";
import { createHttp } from "../src/http.js";
import { fakeNet } from "./helpers.mjs";

const kind = async (p) => p.then(() => "ok", (e) => e.kind);

test("every failure says what it was, instead of looking like an empty board", async () => {
  const { http } = fakeNet({
    "https://a.com/404": { status: 404 }, "https://b.com/403": { status: 403 }, "https://c.com/500": { status: 500 },
    "https://d.com/html": { body: "<html>" }, "https://e.com/": new Error("ECONNRESET"), "https://f.com/422": { status: 422 },
  });
  assert.equal(await kind(http.json("https://a.com/404")), "not_found");
  assert.equal(await kind(http.json("https://b.com/403")), "refused");
  assert.equal(await kind(http.json("https://c.com/500")), "server_error");
  assert.equal(await kind(http.json("https://d.com/html")), "bad_data");
  assert.equal(await kind(http.json("https://e.com/")), "network");
  assert.equal(await kind(http.json("https://f.com/422")), "bad_data");
});

test("a 429 pauses the platform, then the request succeeds", async () => {
  let n = 0;
  const { http, elapsed } = fakeNet({ "https://x.com/j": () => (++n === 1 ? { status: 429, headers: { "retry-after": "7" } } : { body: { ok: 1 } }) });
  assert.deepEqual(await http.json("https://x.com/j"), { ok: 1 });
  assert.ok(elapsed() >= 30_000);
  assert.equal(http.stats.retries, 1);
});

test("a 403 is not retried", async () => {
  const { http, calls } = fakeNet({ "https://x.com/j": { status: 403 } });
  await kind(http.json("https://x.com/j"));
  assert.equal(calls.length, 1);
});

test("Workday tenants share one lane: spaced out, one at a time", async () => {
  let active = 0, most = 0;
  const http = createHttp({
    fetch: async (url) => {
      most = Math.max(most, ++active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return { ok: true, status: 200, url, text: async () => "{}" };
    },
    sleep: async () => {}, now: () => 0,
  });
  await Promise.all(Array.from({ length: 12 }, (_, i) => http.json(`https://t${i}.wd1.myworkdayjobs.com/x`)));
  assert.equal(most, 1);
});

test("a refusing employer is asked three times at most, and does not silence the others", async () => {
  const { http, calls } = fakeNet({ "https://citi.wd5.myworkdayjobs.com/*": { status: 429, headers: { server: "cloudflare" } }, "https://*": { body: {} } });
  const citi = Array.from({ length: 10 }, (_, i) => http.json(`https://citi.wd5.myworkdayjobs.com/${i}`).then(() => "ok", (e) => `${e.kind}: ${e.message}`));
  const rest = Array.from({ length: 10 }, (_, i) => kind(http.json(`https://t${i}.wd5.myworkdayjobs.com/x`)));
  assert.deepEqual(await Promise.all(rest), Array(10).fill("ok"));
  const out = await Promise.all(citi);
  assert.equal(calls.filter((c) => c.url.includes("citi")).length, 3);
  assert.ok(out.every((k) => /^(refused|skipped)/.test(k)), out.join("; "));
  assert.deepEqual(http.refusingHosts(), ["citi.wd5.myworkdayjobs.com"]);
});

test("a refusal says who sent it", async () => {
  const { http } = fakeNet({ "https://x.com/j": { status: 429, headers: { server: "cloudflare", "retry-after": "60" } } });
  await assert.rejects(http.json("https://x.com/j"), /too many requests, asked to wait 60s, answered by cloudflare/);
});

test("requests identify themselves honestly", async () => {
  const { http, calls } = fakeNet({ "https://x.com/j": { body: {} } });
  await http.json("https://x.com/j");
  assert.match(calls[0].init.headers["user-agent"], /^poland-role-pipeline/);
});

test("a longer wait asked for by the site is respected", async () => {
  let n = 0;
  const { http, elapsed } = fakeNet({ "https://x.com/j": () => (++n === 1 ? { status: 429, headers: { "retry-after": "90" } } : { body: {} }) });
  await http.json("https://x.com/j");
  assert.ok(elapsed() >= 90_000);
});

test("the run stops sending when its time is up", async () => {
  const { http } = fakeNet({ "https://*": { body: {} } }, { budgetMs: 6_000 });
  const kinds = [];
  for (let i = 0; i < 8; i++) kinds.push(await kind(http.json("https://a.wd1.myworkdayjobs.com/x")));
  assert.deepEqual([kinds[0], kinds.at(-1)], ["ok", "skipped"]);
});
