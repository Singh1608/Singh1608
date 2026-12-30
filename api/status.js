// Is the pipeline working? Public and read-only: counts and board names.

import { guarded, usingLegacy } from "../src/source.js";
import { sharedDb } from "../src/db.js";
import { statusOf } from "../src/status.js";

export default guarded(async (req, res) => {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("cache-control", "public, s-maxage=30");
  if (usingLegacy()) return res.status(200).json({ verdict: "preview without a database: showing the old pipeline's data" });
  return res.status(200).json(await statusOf(await sharedDb()));
});
