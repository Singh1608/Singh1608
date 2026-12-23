//   GET /api/jobs          every role, compact, ranked
//   GET /api/jobs?id=<id>  one role with its score breakdown and resume keywords
//
// Public: it holds postings and scores. What he did about a role is private and
// comes from /api/tracking.

import { currentView, guarded, hasDb } from "../src/source.js";
import { sharedDb } from "../src/db.js";
import { detailOf, listItem } from "../src/view.js";
import { lastRun } from "../src/store.js";

export default guarded(async (req, res) => {
  res.setHeader("access-control-allow-origin", "*");
  const { roles, sample } = await currentView();
  const id = req.query?.id;
  if (id) {
    const role = roles.find((r) => r.id === id);
    if (!role) return res.status(404).json({ error: "no such role" });
    res.setHeader("cache-control", "public, s-maxage=60");
    return res.status(200).json(detailOf(role));
  }
  const run = hasDb() ? await lastRun(await sharedDb(), "scrape") : null;
  res.setHeader("cache-control", "public, s-maxage=60, stale-while-revalidate=600");
  return res.status(200).json({ updated_at: run?.finished_at || null, sample, count: roles.length, jobs: roles.map(listItem) });
});
