// Will this employer consider someone who does not live in Poland yet?
//
// He lives in Dubai and would relocate. "Warsaw, hybrid" is fine: that is where
// the job is. "We are looking for Poland based candidates" is not: that is about
// where the applicant is today, and he is screened out before anyone reads his
// CV. This file tells the two apart, one sentence at a time, and keeps the
// sentence so the page can show what the employer actually wrote.
//
//   limit    only takes people already in Poland. The role is excluded.
//   permit   wants an existing right to work in the EU, or offers no visa.
//            Kept, and shown: whether it rules him out depends on his papers.
//   welcome  offers a visa or help with relocating.

const PEOPLE = "(?:candidates?|applicants?|contractors?|freelancers?|residents?|people|professionals?|individuals?|persons?)";
const PLACED = "(?:based|located|living|residing|resident|domiciled)";
// Cities count only where the wording is already about the person.
const HERE = "(?:poland|warsaw|warszawa|krak[oó]w|cracow|wroc[lł]aw|gda[nń]sk|pozna[nń]|[lł][oó]d[zź]|katowice)";
const re = (s) => new RegExp(s, "i");

const LIMIT = [
  re(`\\b(?:poland|polish)[- ]based\\s+(?:\\w+\\s+)?${PEOPLE}\\b`),
  re(`\\b${PEOPLE}\\b[^.]{0,25}\\b(?:must|need to|have to|has to|should|are required to)\\b[^.]{0,25}\\b(?:${PLACED}|live|reside)\\b[^.]{0,20}\\b${HERE}\\b`),
  re(`\\b(?:you|must|need to|have to)\\b[^.]{0,20}\\b(?:must|need to|have to|currently|already)?\\s*be\\s+(?:currently |already |physically |permanently )*${PLACED}\\s+(?:in|within)\\s+poland\\b`),
  re(`\\b(?:currently|already|permanently)\\s+(?:${PLACED}|live|reside)\\s+(?:in|within)\\s+${HERE}\\b`),
  re(`\\b(?:only|exclusively|open (?:only )?(?:to|for)|looking for|seeking|accept\\w*|consider\\w*)\\b[^.]{0,30}\\b${PEOPLE}\\b[^.]{0,15}\\b(?:${PLACED}|who (?:are|live|reside))\\b[^.]{0,20}\\b(?:in|within)\\s+${HERE}\\b`),
  re(`\\b(?:only|exclusively|open only)\\b[^.]{0,20}\\b${PEOPLE}\\s+from\\s+(?:within\\s+)?poland\\b`),
  re(`\\b${PEOPLE}\\s+(?:from|in|within)\\s+poland\\s+only\\b`),
  // "candidates based in Lithuania, Latvia, Estonia, or Poland", "candidates
  // across Poland", "find strong Poland-based Business Analysts" (people, plural;
  // "a Poland-based AVP" describes the job).
  re(`\\b(?:open(?:ed)?|suitable|looking|only|exclusively)\\b[^.]{0,20}\\b${PEOPLE}\\s+(?:${PLACED}\\s+)?(?:anywhere\\s+)?(?:in|within|across|from)\\b[^.]{0,60}\\bpoland\\b`),
  re("\\b(?:find|hire|hiring|recruit\\w*|looking for|seeking)\\b[^.]{0,30}\\bpoland[- ]based\\s+(?:[\\w/]+\\s+){0,3}(?:analysts|consultants|managers|specialists|engineers|experts|professionals)\\b"),
  re(`\\b(?:must|need to|have to|required to)\\b[^.]{0,60}\\b(?:reside|live|be ${PLACED})\\s+(?:in|within)\\s+${HERE}\\b`),
  re("\\b(?:poland|polish) citizens?\\s*(?:\\(|only|$)|\\bcitizens? of poland\\b"),
  re("\\bresiden(?:ce|cy)\\s+(?:in|of)\\s+poland\\b"),
  re("\\blocal candidates only\\b|\\bonly local candidates\\b"),
  re("\\b(?:miejsce zamieszkania|zamieszkani[ea])\\b[^.]{0,25}\\b(?:polsk|warszaw|krak[oó]w|mazowieck|wroc[lł]aw)"),
  re("\\b(?:tylko|wy[lł][aą]cznie)\\b[^.]{0,30}\\bkandydat\\w*[^.]{0,30}\\b(?:z|w)\\s+pols"),
];
// "…or able to relocate" in the same breath reopens the door.
const WILL_MOVE = /\b(?:or|and|if you(?:'re| are)?)\b[^.]{0,40}\brelocat|\b(?:willing|able|ready|open|prepared)\s+to\s+relocat|\brelocat\w*\s+to\s+(?:poland|warsaw|krak|cracow|wroc|gda|pozna)/i;
// Projects abroad: moving there says nothing about moving to Poland.
const ABROAD = /\b(?:qatar|doha|middle east|saudi|riyadh|denmark|billund|germany|switzerland)\b/i;

const RIGHT = "(?:work(?:ing)? permits?|right to work|work(?:ing)? authori[sz]ation|legal(?:ly)? (?:right|able|authori[sz]ed|entitled|eligible)|authori[sz]ed to work|eligib\\w+ to work|(?:legal(?:ly)? )?working rights|(?:legally|lawfully) work|eu (?:citizenship|passport|work permit))";
const PERMIT = [
  re(`\\b${RIGHT}\\b[^.;]{0,60}\\b(?:required|mandatory|needed|necessary|must|only)\\b`),
  re(`\\b(?:must|should|need(?:s|ed)?|required?|requires|only)\\b[^.;]{0,60}\\b${RIGHT}\\b`),
  re(`^\\W*(?:valid |legally |existing )*${RIGHT}\\b`),
  re("\\b(?:do(?:es)? not|don't|cannot|can't|can not|unable to|not able to|no)\\b[^.;]{0,40}\\b(?:visas?|sponsor\\w*|work permits?)\\b"),
  re("\\bwithout (?:visa )?sponsorship\\b"),
  /\bable to work in (?:poland|the european union|the eu)\b|\bability to work in (?:poland|the european union|the eu)\b/i,
  // Living in Europe already, which is not the same as Poland.
  re(`\\b(?:open(?:ed)?|only|suitable)\\b[^.]{0,20}\\b${PEOPLE}\\s+${PLACED}\\s+(?:in|within)\\s+(?:the\\s+)?(?:europe|eu\\b)`),
  re("\\bcitizenship of an? (?:eu|european)|\\b(?:eu|european union) citizen(?:s|ship)?\\b"),
];
// Card schemes, project sponsors and sponsored courses are not immigration,
// American visas are not his concern, and a heading ("Right to work:") says nothing yet.
const NOT_IMMIGRATION = /:$|\bin the (?:u\.s\.|us\b|united states)|\b(?:mastercard|card scheme|chargeback|bin sponsor|project sponsor|executive sponsor|programme sponsor|program sponsor|sponsored (?:training|course|conference))\b/i;

const WELCOME = [
  /\bvisa (?:and relocation )?(?:sponsorship|support)\s+(?:is\s+)?(?:provided|available|offered|included)\b/i,
  /\bwe (?:do |can |will |also )*(?:sponsor|offer|provide|support)\b[^.;]{0,60}\b(?:visas?|work permits?|relocation)\b/i,
  /\beffort to get you a visa\b/i,
  /\brelocation (?:package|support|assistance|bonus|allowance|budget)\b(?! within)/i,
];

const sentences = (t) => String(t || "").split(/\n+|(?<=[.!?;•])\s+/).map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
// At most 160 characters, always including the words that matched.
const quote = (s, rules) => {
  const at = Math.min(...rules.map((r) => s.search(r)).filter((i) => i >= 0));
  const from = s.length > 160 && at > 40 ? s.lastIndexOf(" ", at - 20) + 1 : 0;
  return (from ? "… " : "") + s.slice(from, from + 160).replace(/^[^\p{L}\p{N}]+/u, "").trim();
};

export function eligibility(text) {
  const out = { limit: null, permit: null, welcome: null };
  let canMove = false;
  for (const s of sentences(text)) {
    if (/\b(?:based|located|resid\w+|live|living)\b/i.test(s) && WILL_MOVE.test(s) && !ABROAD.test(s)) canMove = true;
    if (!out.limit && LIMIT.some((r) => r.test(s)) && !/\?$/.test(s) && !(WILL_MOVE.test(s) && !ABROAD.test(s))) out.limit = quote(s, LIMIT);
    if (NOT_IMMIGRATION.test(s)) continue;
    const no = PERMIT.some((r) => r.test(s));
    if (!out.permit && no) out.permit = quote(s, PERMIT);
    if (!out.welcome && !no && !ABROAD.test(s) && WELCOME.some((r) => r.test(s))) out.welcome = quote(s, WELCOME);
  }
  // Said anywhere in the posting, "or able to relocate" counts.
  if (canMove) out.limit = null;
  return out;
}

// Questions on the application form that sort people by where they are. They
// are shown, not used to exclude: the form asks, but does not say what it does
// with the answer.
const ASKS = /\b(?:are you|do you)\b[^?]{0,40}\b(?:based|located|living|resid\w*|live)\b[^?]{0,20}\bpoland\b|\bcurrent location\b|\bcountry do you currently (?:reside|live)|\bresidence status in poland\b/i;
const ASKS_PERMIT = /\b(?:visa|sponsorship|work permits?|right to work|entitling you to work)\b/i;
export function formQuestions(labels = []) {
  const clean = labels.map((l) => String(l || "").replace(/\s+/g, " ").trim());
  return { location: clean.find((l) => ASKS.test(l))?.slice(0, 160) || null, permit: clean.find((l) => ASKS_PERMIT.test(l))?.slice(0, 160) || null };
}

// How the job is contracted. Freelance ("B2B") means invoicing as a business, so
// there is no employer to sponsor a visa. The label on the listing wins ("B2B",
// "UoP, B2B", "Permanent"), then the text. The hidden employmentType comes last:
// FULL_TIME there means hours, not an employment contract, so it settles nothing.
// Returns "employment", "freelance", "either" or null when nothing says.
const FREELANCE = /\bb2b\s+(?:contracts?|cooperation|agreement|basis|only|net|vat)\b|\b(?:on|via|contract type:?|contract:|cooperation:?)\s+(?:an?\s+)?b2b\b|\(b2b\b|\/\s*b2b\b|\bvat[,)]?\s*\(?b2b\b|\bbased on a b2b\b|\bfreelance contract\b/i;
const EMPLOYED = /\bcontract of employment\b|\bemployment contract\b|\bumow[aęy] o prac[eęy]\b|\buop\b|\bpermanent (?:contract|position|role|employment)\b/i;
const kind = (f, e) => (f && e ? "either" : f ? "freelance" : e ? "employment" : null);
export function contractOf(text, listed = null) {
  const all = [listed].flat().filter(Boolean).join(",").toLowerCase(), t = String(text || "");
  return kind(/\bb2b\b/.test(all), /\buop\b|permanent|umowa o prac/.test(all))
    || kind(FREELANCE.test(t), EMPLOYED.test(t))
    || (/contractor/.test(all) ? (/full_time/.test(all) ? "either" : "freelance") : null);
}

// A posting written in Polish is for people who read Polish, whether or not it
// says so. Polish letters are 5 to 8% of Polish text, and a rounding error in an
// English posting with a Polish address or legal line in it.
export function writtenInPolish(text) {
  const letters = String(text || "").match(/\p{L}/gu)?.length || 0;
  return letters > 200 && (String(text).match(/[ąćęłńśźżĄĆĘŁŃŚŹŻ]/g)?.length || 0) / letters > 0.03;
}
