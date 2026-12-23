// Is it working? Read by /api/status, `pipeline status` and the page footer.

import { BOARDS, boardKey } from "./boards.js";
import { boardHealth, lastRun } from "./store.js";

const STALE_HOURS = 30;
const hours = (iso) => (iso ? Math.round(((Date.now() - Date.parse(iso)) / 3_600_000) * 10) / 10 : null);

export async function statusOf(db) {
  const [run, hunt, health] = await Promise.all([lastRun(db, "scrape"), lastRun(db, "headhunt"), boardHealth(db)]);
  const s = run?.summary || {};
  const failed = s.boards_failed || [];
  const active = new Set(BOARDS.map(boardKey));
  const dark = health.filter((b) => active.has(b.board) && b.outcome !== "ok");
  const byPlatform = {};
  for (const b of dark) {
    const p = (byPlatform[b.platform] ||= { failing: 0, outcomes: {} });
    p.failing++;
    const label = b.http_status ? `${b.outcome} ${b.http_status}` : b.outcome;
    p.outcomes[label] = (p.outcomes[label] || 0) + 1;
  }

  let verdict;
  if (!run) verdict = "no scrape has finished yet";
  else if (!run.ok) verdict = `last scrape FAILED: ${s.error || `only ${s.boards_ok} of ${s.boards_read} boards could be read`}`;
  else if (hours(run.finished_at) > STALE_HOURS) verdict = `stale: the last scrape finished ${hours(run.finished_at)} hours ago`;
  else if (failed.length) verdict = `working, ${failed.length} of ${s.boards_read} boards could not be read last night`;
  else verdict = "working";

  return {
    verdict,
    last_run: run && { started_at: run.started_at, finished_at: run.finished_at, ok: run.ok, ...s },
    hours_since_last_run: hours(run?.finished_at),
    boards_failing_by_platform: byPlatform,
    boards_failing: dark.map((b) => ({ board: b.board, outcome: b.outcome, http_status: b.http_status, detail: b.detail, last_ok: b.last_ok })),
    last_headhunt: hunt && { at: hunt.finished_at, ...hunt.summary },
    // Names the 7:00 routine reads. One run now does both jobs.
    last_verify: run && {
      finished_at: run.finished_at, checked: s.checked ?? null, newly_closed: s.newly_closed || [],
      open: s.states?.open ?? null, unknown: s.states?.unconfirmed ?? null,
    },
    hours_since_last_verify: hours(run?.finished_at),
  };
}
