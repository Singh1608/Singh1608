// Where the API reads from.
//
// Normally the database. A preview deployment without one shows the old
// pipeline's data, read-only, so the new page can be judged before anything is
// set up. Production never does this: after the switch the old address IS this
// site, and it would be asking itself.

import { sharedDb } from "./db.js";
import { fetchLegacy } from "./legacy.js";
import { buildView, loadView } from "./view.js";

export const hasDb = () => !!process.env.DATABASE_URL;
export const usingLegacy = () => !hasDb() && process.env.VERCEL_ENV === "preview";

export async function currentView() {
  if (usingLegacy()) {
    const { jobs, scores } = await fetchLegacy();
    return { roles: buildView(jobs, new Map(Object.entries(scores))), sample: true };
  }
  return { roles: await loadView(await sharedDb()), sample: false };
}

// Wraps a handler so a missing or failing database is a clear 503, not a crash.
export function guarded(handler) {
  return async (req, res) => {
    try {
      if (!hasDb() && !usingLegacy()) return res.status(503).json({ error: "the database is not connected yet (DATABASE_URL is not set)" });
      return await handler(req, res);
    } catch (err) {
      console.error(err);
      // The message can name database hosts, so it stays in the log.
      return res.status(503).json({ error: "the pipeline's data could not be read just now" });
    }
  };
}
