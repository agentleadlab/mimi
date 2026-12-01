// Tidies what agents type in win posts so the public widget reads cleanly:
// "seth moler" → "Seth Moler", "HUNTER" → "Hunter", "Payley Hendrickson👑" → "Payley Hendrickson",
// "moo" → "Mutual of Omaha", "Forresters" → "Foresters".

// Emoji, flags, enclosed letters (🅿), and other pictographic symbols.
const EMOJI = /[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u{1F100}-\u{1F1FF}️‍⃣]|\p{So}/gu;
const KEEP_UPPER = new Set(["II", "III", "IV", "VI", "VII", "VIII", "MD", "CEO"]);
const SUFFIX = { jr: "Jr", sr: "Sr", ii: "II", iii: "III", iv: "IV" };

/** Capitalise a word that's all lower or ALL CAPS; leave mixed case (McDonald, DeShawn) alone. */
function fixPart(part, { keepShortCaps }) {
  const letters = part.replace(/[^\p{L}]/gu, "");
  if (!letters) return part;
  const allLower = letters === letters.toLowerCase();
  const allUpper = letters === letters.toUpperCase();
  if (allUpper && letters.length <= (keepShortCaps ? 4 : 2)) return part; // TV, GTL, SBLI
  if (KEEP_UPPER.has(part) || (!allLower && !allUpper)) return part;
  // Capitalise the start and after apostrophes: o'neil → O'Neil.
  return part.toLowerCase().replace(/(^|['’])(\p{L})/gu, (_, sep, ch) => sep + ch.toUpperCase());
}

function fixWord(word, opts) {
  const bare = word.toLowerCase().replace(/\.$/, "");
  if (SUFFIX[bare]) return SUFFIX[bare] + (word.endsWith(".") ? "." : "");
  return word.split("-").map((p) => fixPart(p, opts)).join("-");
}

const titleCase = (text, opts = {}) =>
  text
    .split(" ")
    .map((w) => (w ? fixWord(w, opts) : w))
    .join(" ");

/**
 * The agent's name as it should appear publicly. Drops emoji, the agency/team after
 * "/", "|", " - " or " I " ("Chris Nguyen I Wolfpack"), and fixes capitalisation.
 */
export function cleanAgentName(name) {
  let s = String(name ?? "").normalize("NFKC").replace(EMOJI, " ").replace(/^\s*@/, "");
  s = s.split(/\s*[/|]\s*|\s+[-–—]\s+/)[0];
  // "Chris Nguyen I Wolfpack": a lone capital I after a two-word name is a separator.
  s = s.replace(/^(\S+\s+\S+)\s+I\s+\p{Lu}.*$/u, "$1");
  s = s.replace(/(\p{L})[._](?=\p{L})/gu, "$1 "); // Eman.Nazco → Eman Nazco
  s = s.replace(/[^\p{L}\p{N}\s'’.-]/gu, " ").replace(/\s+/g, " ").trim();
  s = s.replace(/^[-.'’\s]+|[-'’\s]+$/g, "");
  return titleCase(s);
}

// Carrier spellings and shorthand agents use → the name to show. Keys are lowercased with
// everything but letters, digits and & removed.
const CARRIERS = {
  "Mutual of Omaha": ["moo", "mutualofomaha", "mutualomaha", "omaha"],
  "American Amicable": ["americanamicable", "amam", "amicable", "aa"],
  Foresters: ["foresters", "forresters", "forester", "forrester", "forestersfinancial"],
  Transamerica: ["transamerica", "trans", "ta", "transam", "tamerica"],
  Americo: ["americo", "amerco"],
  Aetna: ["aetna", "aetnacvs", "cvsaetna", "cvs", "aetnaaccendo", "accendo"],
  Corebridge: ["corebridge", "corebridgefinancial", "cb", "aig"],
  "Baltimore Life": ["baltimorelife", "baltimore", "bl", "baltlife"],
  Ethos: ["ethos", "ethoslife"],
  InstaBrain: ["instabrain", "ib"],
  "Royal Neighbors": ["royalneighbors", "royalneighborsofamerica", "rnoa", "royalneighbor"],
  "National Life Group": ["nlg", "nationallife", "nationallifegroup"],
  "Globe Life": ["gl", "globelife", "globe"],
  Aflac: ["aflac"],
  "Guarantee Trust Life": ["gtl", "guaranteetrust", "guaranteetrustlife"],
  "Liberty Bankers Life": ["lbl", "libertybankers", "libertybankerslife"],
  "F&G": ["f&g", "fg", "fidelityguaranty", "fidelity&guaranty", "fidelityandguaranty"],
  "Fidelity Life": ["fidelitylife"],
  "John Hancock": ["johnhancock", "hancock", "jh"],
  "Lincoln Financial": ["lincoln", "lincolnfinancial", "lfg"],
  "North American": ["northamerican", "nac", "northamericancompany"],
  "CICA Life": ["cica", "cicalife"],
  "Great Western": ["greatwestern", "gwic"],
  "SBLI": ["sbli"],
  "United Home Life": ["unitedhomelife", "uhl"],
  "Senior Life": ["seniorlife"],
  "Prosperity Life": ["prosperity", "prosperitylife", "sagicor"],
  "Gerber Life": ["gerber", "gerberlife"],
  "Columbian Financial": ["columbian", "cfg", "columbianfinancial"],
  "American Equity": ["americanequity"],
  "Banner Life": ["banner", "bannerlife"],
  "Protective Life": ["protective", "protectivelife"],
  "Pacific Life": ["pacific", "pacificlife"],
  Allstate: ["allstate"],
  Assurity: ["assurity"],
  Ladder: ["ladder", "ladderlife"],
  "Legal & General": ["lgamerica", "legalgeneral", "legal&general", "lga"],
  Symetra: ["symetra"],
  Securian: ["securian", "minnesotalife"],
  "Elco Mutual": ["elco", "elcomutual"],
  "Polish Falcons": ["polishfalcons"],
};
const ALIAS = new Map(Object.entries(CARRIERS).flatMap(([name, keys]) => [[key(name), name], ...keys.map((k) => [k, name])]));

function key(text) {
  return String(text).toLowerCase().replace(/[^a-z0-9&]/g, "");
}

/** The carrier's proper name: known shorthand is expanded, everything else is just capitalised. */
export function cleanCarrier(carrier) {
  const s = String(carrier ?? "").normalize("NFKC").replace(EMOJI, " ").replace(/\s+/g, " ").trim();
  if (!s) return null;
  const exact = ALIAS.get(key(s));
  if (exact) return exact;
  // "NLG Flex-Life", "Moo GUL": a known carrier, then a product name (dropped; the tag is the carrier).
  const words = s.split(" ");
  for (let n = Math.min(3, words.length - 1); n >= 1; n--) {
    const name = ALIAS.get(key(words.slice(0, n).join(" ")));
    if (name) return name;
  }
  return titleCase(s, { keepShortCaps: true });
}

/** Lead types are mostly consistent already; just tidy spacing and stray emoji. */
export function cleanLeadType(leadType) {
  const s = String(leadType ?? "").replace(EMOJI, " ").replace(/\s+/g, " ").trim();
  return s || null;
}
