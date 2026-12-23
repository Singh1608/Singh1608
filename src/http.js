// Every request to a job board goes through here.
//
// The old build sent all 169 boards at once and turned every failure into an
// empty list, so "Workday refused us" and "no roles today" looked the same.
// Two rules replace that:
//
//   1. A request either returns data or throws a FetchProblem that says what
//      went wrong. Nothing is swallowed.
//   2. Hosts that share a platform share a lane: a few requests at a time,
//      spaced out. HTTP 429 ("too many requests") pauses the whole lane, for
//      longer each time. If that does not help, or several employers refuse in
//      a row, the lane closes for the rest of the run.
//
// The user agent is honest. If a site does not want this client, the role is
// reported as unconfirmed; there is no attempt to look like a browser.

export const USER_AGENT = "poland-role-pipeline/2.0 (personal job search; one run a day)";

export class FetchProblem extends Error {
  // kind: not_found | refused | server_error | timeout | network | bad_data | skipped
  constructor(kind, { status = null, url = "", detail = "" } = {}) {
    super(`${kind}${status ? ` (HTTP ${status})` : ""}${detail ? `: ${detail}` : ""}`);
    this.name = "FetchProblem";
    this.kind = kind;
    this.status = status;
    this.url = url;
  }
}

const LANES = [
  { key: "workday", re: /\.myworkday(jobs|site)\.com$/, concurrency: 1, gapMs: 5000 },
  { key: "greenhouse", re: /(^|\.)greenhouse\.io$/, concurrency: 3, gapMs: 200 },
  { key: "smartrecruiters", re: /(^|\.)smartrecruiters\.com$/, concurrency: 2, gapMs: 300 },
  { key: "teamtailor", re: /(^|\.)teamtailor\.com$/, concurrency: 2, gapMs: 300 },
  { key: "traffit", re: /(^|\.)traffit\.com$/, concurrency: 2, gapMs: 300 },
  { key: "workable", re: /(^|\.)workable\.com$/, concurrency: 1, gapMs: 1000 },
  { key: "lever", re: /(^|\.)lever\.co$/, concurrency: 2, gapMs: 300 },
  { key: "ashby", re: /(^|\.)ashbyhq\.com$/, concurrency: 2, gapMs: 300 },
  { key: "oracle", re: /\.oraclecloud\.com$/, concurrency: 2, gapMs: 400 },
];
const DEFAULT_LANE = { concurrency: 2, gapMs: 400 };

export function laneFor(host) {
  const lane = LANES.find((l) => l.re.test(host));
  return lane || { key: host, ...DEFAULT_LANE };
}

const RETRYABLE = new Set([408, 429, 500, 502, 503, 504]);

export function createHttp({
  fetch: fetchFn = globalThis.fetch,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  now = Date.now,
  timeoutMs = 15_000,
  attempts = 3,
  // Consecutive refusals from different hosts in one lane before it closes.
  breakerLimit = 6,
  // Pauses after a 429, while nothing in the lane succeeds. Then it closes.
  pausesMs = [30_000, 60_000, 120_000, 240_000],
  // After this long nothing more is sent, so a run always gets to save.
  budgetMs = Infinity,
} = {}) {
  const lanes = new Map();
  const stats = { requests: 0, retries: 0, pauses: 0 };
  const started = now();

  function laneState(host) {
    const cfg = laneFor(host);
    if (!lanes.has(cfg.key)) {
      lanes.set(cfg.key, { ...cfg, active: 0, nextAt: 0, waiting: [], refusedHosts: new Set(), pausedUntil: 0, pauses: 0, closed: false });
    }
    return lanes.get(cfg.key);
  }

  async function enter(lane) {
    if (lane.active >= lane.concurrency) await new Promise((r) => lane.waiting.push(r));
    else lane.active++;
    const at = Math.max(now(), lane.nextAt);
    lane.nextAt = at + lane.gapMs;
    if (at > now()) await sleep(at - now());
    // A pause may have started, or grown, while this one waited.
    while (!lane.closed && lane.pausedUntil > now()) await sleep(lane.pausedUntil - now());
  }
  function leave(lane) {
    const next = lane.waiting.shift();
    if (next) next(); // the slot passes straight to the next waiter
    else lane.active--;
  }

  const askedToWait = (res) => Math.min((Number(res?.headers?.get?.("retry-after")) || 0) * 1000, 300_000);

  function pauseLane(lane, sentAt, res) {
    // Requests already in flight when the pause began do not count twice.
    if (sentAt < lane.pausedAt) return;
    if (lane.pauses >= pausesMs.length) { lane.closed = true; return; }
    lane.pausedAt = now();
    lane.pausedUntil = now() + Math.max(askedToWait(res), pausesMs[lane.pauses++]);
    stats.pauses++;
  }

  async function once(url, { method, body, headers, as }) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      stats.requests++;
      const res = await fetchFn(url, {
        method,
        body,
        redirect: "follow",
        signal: controller.signal,
        headers: { "user-agent": USER_AGENT, accept: as === "json" ? "application/json" : "text/html,application/xml,*/*", ...headers },
      });
      if (!res.ok) return { res };
      const raw = await res.text();
      if (as !== "json") return { res, data: raw };
      try {
        return { res, data: JSON.parse(raw) };
      } catch {
        return { res, problem: new FetchProblem("bad_data", { status: res.status, url, detail: "response was not JSON" }) };
      }
    } catch (err) {
      return { problem: new FetchProblem(err.name === "AbortError" ? "timeout" : "network", { url, detail: err.cause?.code || err.message }) };
    } finally {
      clearTimeout(timer);
    }
  }

  // Returns the parsed body, or { data, url } of the final address with `full`.
  async function request(url, { method = "GET", body, headers = {}, as = "json", full = false } = {}) {
    const host = new URL(url).hostname;
    const lane = laneState(host);
    for (let attempt = 0; ; attempt++) {
      if (lane.closed) throw new FetchProblem("skipped", { url, detail: `${lane.key} was refusing requests, so the rest were not sent` });
      if (now() - started > budgetMs) throw new FetchProblem("skipped", { url, detail: "the run was out of time" });
      await enter(lane);
      let out, sentAt;
      try {
        // The lane may have closed while this request waited its turn.
        if (lane.closed) continue;
        sentAt = now();
        out = await once(url, { method, body, headers, as });
      } finally {
        leave(lane);
      }
      const status = out.res?.status ?? null;
      if (out.res?.ok && !out.problem) {
        lane.refusedHosts.clear();
        lane.pauses = 0;
        return full ? { data: out.data, url: out.res.url || url } : out.data;
      }
      const retry = attempt + 1 < attempts && (out.problem ? out.problem.kind !== "bad_data" : RETRYABLE.has(status));
      if (status === 429) pauseLane(lane, sentAt, out.res);
      if (retry) {
        stats.retries++;
        if (status !== 429) await sleep(Math.max(askedToWait(out.res), 2000 * 2 ** attempt));
        continue;
      }
      if (out.problem) throw out.problem;
      if (status === 404 || status === 410) throw new FetchProblem("not_found", { status, url });
      if (status === 401 || status === 403 || status === 429) {
        lane.refusedHosts.add(host);
        if (lane.refusedHosts.size >= breakerLimit) lane.closed = true;
        const wait = out.res.headers.get("retry-after");
        throw new FetchProblem("refused", { status, url, detail: status === 429 ? `too many requests${wait ? `, asked to wait ${wait}s` : ""}` : "" });
      }
      throw new FetchProblem(status >= 500 ? "server_error" : "bad_data", { status, url });
    }
  }

  return {
    json: (url, opts) => request(url, { ...opts, as: "json" }),
    text: (url, opts) => request(url, { ...opts, as: "text" }),
    stats,
    closedLanes: () => [...lanes.values()].filter((l) => l.closed).map((l) => l.key),
  };
}
