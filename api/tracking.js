// What he did about each role: status, note, date applied, corrected type.
//
//   GET  /api/tracking                           -> { items: [...] }
//   POST /api/tracking { changes: [{ id, status?, note?, applied_on?, category?, at? }] }
//
// Both need the edit key. Notes and applications are nobody else's business,
// and the page itself is public.

import { bodyOf, denied } from "../src/auth.js";
import { sharedDb } from "../src/db.js";
import { guarded, usingLegacy } from "../src/source.js";
import { cleanChange, loadTracking, track } from "../src/store.js";

export default guarded(async (req, res) => {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
  res.setHeader("access-control-allow-headers", "authorization, content-type");
  res.setHeader("cache-control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (usingLegacy()) return res.status(503).json({ error: "this preview is read-only: changes stay on this device" });
  const no = denied(req);
  if (no) return res.status(no.status).json({ error: no.error });

  const db = await sharedDb();
  if (req.method === "GET") return res.status(200).json({ items: await loadTracking(db) });
  if (req.method !== "POST") return res.status(405).json({ error: "use GET or POST" });

  const changes = bodyOf(req)?.changes;
  if (!Array.isArray(changes) || !changes.length || changes.length > 200) return res.status(400).json({ error: "changes must be a list of 1 to 200 items" });
  const clean = changes.map((c) => [c?.id, cleanChange(c)]);
  const bad = clean.find(([, c]) => typeof c === "string");
  if (bad) return res.status(400).json({ error: bad[1] });
  const items = [];
  for (const [id, change] of clean) items.push(await track(db, id, change));
  return res.status(200).json({ items });
});
