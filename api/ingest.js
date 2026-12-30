// Where the scrape on GitHub saves its results. See src/ingest.js.
//
//   POST /api/ingest { op, args } -> { result }
//
// Takes only a token GitHub signed for this repository's own scrape job. The
// edit key does not work here.

import { bodyOf } from "../src/auth.js";
import { sharedDb } from "../src/db.js";
import { perform, refusal } from "../src/ingest.js";
import { guarded } from "../src/source.js";

export default guarded(async (req, res) => {
  res.setHeader("cache-control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "use POST" });
  const why = await refusal((req.headers?.authorization || "").replace(/^Bearer\s+/i, ""));
  if (why) {
    console.warn("ingest refused:", why);
    return res.status(401).json({ error: "only this repository's scrape job can save here" });
  }
  if (!process.env.DATABASE_URL) return res.status(503).json({ error: "the database is not connected yet" });
  const out = await perform(await sharedDb(), bodyOf(req));
  return out ? res.status(200).json(out) : res.status(400).json({ error: "unknown operation" });
});
