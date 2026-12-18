// Naming styles. AI models reach for the same few fantasy names (Elara, Aldric, the Whispering
// Woods...), so the game hands the Game Master fresh names each turn, drawn at random in
// the code (like the dice) from real names of one culture. Place names are made up: a small
// letter-by-letter model learns how a culture's real places sound, then writes new ones.
import { NAME_BASES } from "./names-data.js";
import { d } from "./rules.js";

export const STYLES = {
  english:       { label: "Anglo-Saxon & medieval English", bases: ["english"] },
  french:        { label: "Medieval French", bases: ["french"] },
  welsh:         { label: "Welsh", bases: ["welsh"] },
  gaelic:        { label: "Gaelic (Irish & Scottish)", bases: ["gaelic"] },
  norse:         { label: "Norse", bases: ["nordic"] },
  slavic:        { label: "Slavic", bases: ["ruthenian", "polish"] },
  roman:         { label: "Roman", bases: ["roman"] },
  greek:         { label: "Greek", bases: ["greek"] },
  mediterranean: { label: "Mediterranean (Italian & Iberian)", bases: ["italian", "castillian", "portuguese"] },
  levant:        { label: "Ancient Near East (Canaan, Phoenicia, Babylon)", bases: ["levantine", "phoenician", "mesopotamian"] },
  egyptian:      { label: "Ancient Egyptian", bases: ["egyptian"] },
  arabic:        { label: "Arabic & desert (with Berber)", bases: ["arabic", "amazigh"] },
  persian:       { label: "Persian", bases: ["iranian"] },
  steppe:        { label: "Steppe (Turkic & Mongol)", bases: ["turkic", "mongolian"] },
  indian:        { label: "Indian", bases: ["sanskrit", "hindustani"] },
  chinese:       { label: "Chinese", bases: ["chinese"] },
  japanese:      { label: "Japanese", bases: ["japanese"] },
};

// Stock AI fantasy names, never offered (some are real names, but the AI wears them out).
export const AVOID = ["Elara", "Aldric", "Aldrich", "Kael", "Kaelen", "Lyra", "Thorne", "Seraphina", "Elowen", "Eldrin",
  "Lirael", "Zephyr", "Rowan", "Cedric", "Elric", "Theron", "Varian", "Mira", "Isolde", "Garrick", "Lysander"];
const AVOIDED = new Set(AVOID.map((n) => n.toLowerCase()));

/** The style an adventure uses: the one chosen on the form, else the one the outline chose. */
export function styleOf(setup) {
  const k = setup?.names && setup.names !== "auto" ? setup.names : setup?.namesChosen;
  return STYLES[k] ? k : null;
}

const pick = (list) => list[d(list.length) - 1];
const pool = (style, field) => STYLES[style].bases.flatMap((b) => NAME_BASES[b][field]).filter((n) => !AVOIDED.has(n.toLowerCase()));

// ---------- made-up place names ----------
const ORDER = 3;
const chains = new Map();
function chainFor(style) {
  if (chains.has(style)) return chains.get(style);
  const real = pool(style, "places").filter((n) => !/\s/.test(n)); // single words train best
  const next = new Map();
  for (const name of real) {
    const s = "^".repeat(ORDER) + name.toLowerCase() + "$";
    for (let i = ORDER; i < s.length; i++) {
      const key = s.slice(i - ORDER, i);
      if (!next.has(key)) next.set(key, []);
      next.get(key).push(s[i]);
    }
  }
  const lengths = real.map((n) => n.length).sort((a, b) => a - b);
  const c = { next, known: new Set(real.map((n) => n.toLowerCase())), real,
    min: Math.max(4, lengths[Math.floor(lengths.length * 0.1)]), max: lengths[Math.floor(lengths.length * 0.9)] };
  chains.set(style, c);
  return c;
}

/** A new place name in the style: sounds like the culture's real places but isn't one of them. */
export function placeName(style) {
  const c = chainFor(style);
  for (let tries = 0; tries < 60; tries++) {
    let s = "^".repeat(ORDER), out = "";
    while (out.length <= c.max + 1) {
      const opts = c.next.get(s.slice(-ORDER));
      if (!opts) break;
      const ch = pick(opts);
      if (ch === "$") break;
      out += ch; s += ch;
    }
    if (out.length < c.min || out.length > c.max || c.known.has(out) || /(.)\1\1/.test(out) || AVOIDED.has(out)) continue;
    return out[0].toUpperCase() + out.slice(1);
  }
  return pick(c.real); // rarely: a real place name will do
}

/** A random handful of names in the style: {people, places}, no repeats. */
export function freshNames(style, { people = 8, places = 4 } = {}) {
  const male = pool(style, "male"), female = pool(style, "female");
  const ppl = new Set();
  for (let i = 0; ppl.size < people && i < people * 10; i++) ppl.add(pick(i % 2 ? female : male));
  const plc = new Set();
  for (let i = 0; plc.size < places && i < places * 10; i++) plc.add(placeName(style));
  return { people: [...ppl], places: [...plc] };
}

/** The names block sent with each turn, or "" if the adventure has no style yet. */
export function freshNamesText(setup) {
  const style = styleOf(setup);
  if (!style) return "";
  const n = freshNames(style);
  return `<fresh_names>\nPeople: ${n.people.join(", ")}\nPlaces: ${n.places.join(", ")}\n</fresh_names>`;
}

/** For the outline when the Game Master chooses the style: a few names from every style. */
export function styleMenu() {
  return Object.entries(STYLES).map(([k, s]) => {
    const n = freshNames(k, { people: 6, places: 3 });
    return `${k} (${s.label}): ${n.people.join(", ")}; places: ${n.places.join(", ")}`;
  }).join("\n");
}

/** Reads the style the Game Master chose from the outline's "NAMING STYLE:" line. */
export function styleFromOutline(text) {
  const m = /NAMING STYLE:\s*\**\s*([A-Za-z]+)/i.exec(text ?? "");
  const k = m?.[1].toLowerCase();
  return STYLES[k] ? k : null;
}

/** The options of a naming-style menu; "auto" says which style the Game Master chose, if any. */
export function namesOptionsHtml(setup) {
  const chosen = setup?.namesChosen && STYLES[setup.namesChosen];
  return `<option value="auto">${chosen ? `Game Master's choice: ${chosen.label}` : "Let the Game Master choose, to suit the world"}</option>`
    + Object.entries(STYLES).map(([k, s]) => `<option value="${k}">${s.label}</option>`).join("");
}
