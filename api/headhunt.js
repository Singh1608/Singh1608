// The 7:00 head-hunt: the shortlist with posting text, and where scores go.
//
//   GET  /api/headhunt[?min=55&brief=1&ids=a,b&urls=u1,u2]
//   POST /api/headhunt { results: { <id>: { score, verdict, parts, gap, summary, text_hash, ... } }, note }
//
// Same request and response as the old build, so the morning routine carries on.

import { bodyOf, denied } from "../src/auth.js";
import { sharedDb } from "../src/db.js";
import { shortlist } from "../src/headhunt.js";
import { guarded, usingLegacy } from "../src/source.js";
import { addScores, finishRun, startRun } from "../src/store.js";

const list = (v) => String(v || "").split(",").map((x) => x.trim()).filter(Boolean);

export default guarded(async (req, res) => {
  res.setHeader("cache-control", "no-store");
  if (usingLegacy()) return res.status(503).json({ error: "this preview has no database" });
  const no = denied(req);
  if (no) return res.status(no.status).json({ error: no.error });
  const db = await sharedDb();

  if (req.method === "GET") {
    const q = req.query || {};
    const min = Number(q.min);
    return res.status(200).json(await shortlist(db, {
      ...(q.min && Number.isFinite(min) ? { min } : {}), ids: list(q.ids), urls: list(q.urls), short: q.brief === "1" || q.brief === "true",
    }));
  }
  if (req.method !== "POST") return res.status(405).json({ error: "use GET or POST" });
  const body = bodyOf(req);
  if (!body?.results || typeof body.results !== "object") return res.status(400).json({ error: "results must be an object" });
  const run = await startRun(db, "headhunt");
  const out = await addScores(db, body.results, body.note);
  await finishRun(db, run, true, { saved: out.saved, rejected: out.rejected.length, note: String(body.note || "").slice(0, 300) || null });
  return res.status(200).json(out);
});
