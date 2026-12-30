// Recruiter search and message drafts (src/outreach.js), behind the edit key:
// every search and lookup spends Apollo credits, and this was open to anyone.

import { denied } from "../src/auth.js";
import handler from "../src/outreach.js";

export default async function (req, res) {
  if (req.method !== "OPTIONS") {
    const no = denied(req);
    if (no) return res.status(no.status).json({ status: "error", message: no.error });
  }
  return handler(req, res);
}
