// Turning HTML and XML from job boards into plain text.

export const MAX_TEXT = 20_000;
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", ndash: "–", mdash: "—", rsquo: "’", oacute: "ó" };

export function decode(s) {
  return String(s ?? "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, e) => ENTITIES[e.toLowerCase()] ?? m);
}

// Greenhouse sends its HTML entity-escaped, so decode, strip the tags, then
// decode what the tags were hiding.
export function plainText(html) {
  if (!html) return "";
  return decode(decode(html)
    .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/?(p|div|li|ul|ol|br|h\d|tr|section)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " "))
    .replace(/\u0000/g, "") // Postgres text cannot hold NUL
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim()
    .slice(0, MAX_TEXT);
}

export const oneLine = (html) => plainText(html).replace(/\s+/g, " ").trim();

export const joinLoc = (...parts) =>
  [...new Set(parts.flat(3).map((p) => String(p ?? "").trim()).filter(Boolean))].join(" | ");

// Reads a date in any form a board sends and returns ISO, or null. Never throws:
// one malformed date must not lose a whole board.
export function isoDate(v) {
  if (v === null || v === undefined || v === "") return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

// How alike two postings are, 0 to 1, by the words they share. Career sites add
// rotating "similar jobs" and page chrome to the same posting, which changed the
// text's hash every day and sent unchanged roles back for scoring.
export function similarity(a, b) {
  const words = (t) => new Set(String(t || "").toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []);
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return 0;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / (x.size + y.size - shared);
}
