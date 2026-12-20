// Game rules that live in code, so the AI can't fudge them.
// The rules are original but follow familiar tabletop conventions:
// a d20 plus an ability modifier plus a proficiency bonus, against a target number.

import { ensureJournal, journalText } from "./journal.js";
import { ensurePlaces, placesText } from "./places.js";
import { ensureCompanions, restCompanions, companionsText } from "./companions.js";
import { POINTS_PER_LEVEL, MAX_LEVEL, progressText } from "./progress.js";
import { ensureLevels, levelGains, levelsText, hpPerLevelBonus, luckBonus } from "./levels.js";

export const STATS = ["STR", "DEX", "CON", "INT", "WIS", "CHA"];
export const STAT_NAMES = { STR: "Strength", DEX: "Dexterity", CON: "Constitution", INT: "Intelligence", WIS: "Wisdom", CHA: "Charisma" };

export const SKILLS = {
  Athletics: "STR",
  Acrobatics: "DEX", "Sleight of Hand": "DEX", Stealth: "DEX",
  Arcana: "INT", History: "INT", Investigation: "INT", Nature: "INT", Religion: "INT",
  "Animal Handling": "WIS", Insight: "WIS", Medicine: "WIS", Perception: "WIS", Survival: "WIS",
  Deception: "CHA", Intimidation: "CHA", Performance: "CHA", Persuasion: "CHA",
};

// Weapons by the word that names them in an item ("Elven longsword" is a longsword).
// Longer names come first so "heavy crossbow" isn't read as "crossbow".
export const WEAPONS = {
  "heavy crossbow": { dice: "1d10", type: "ranged" },
  "light crossbow": { dice: "1d8", type: "ranged" },
  greatsword:   { dice: "2d6",  type: "melee" },
  greataxe:     { dice: "1d12", type: "melee" },
  longsword:    { dice: "1d8",  type: "melee" },
  battleaxe:    { dice: "1d8",  type: "melee" },
  warhammer:    { dice: "1d8",  type: "melee" },
  "short sword": { dice: "1d6", type: "finesse" },
  rapier:       { dice: "1d8",  type: "finesse" },
  scimitar:     { dice: "1d6",  type: "finesse" },
  dagger:       { dice: "1d4",  type: "finesse" },
  quarterstaff: { dice: "1d6",  type: "melee" },
  mace:         { dice: "1d6",  type: "melee" },
  spear:        { dice: "1d6",  type: "melee" },
  handaxe:      { dice: "1d6",  type: "melee" },
  club:         { dice: "1d4",  type: "melee" },
  longbow:      { dice: "1d8",  type: "ranged" },
  shortbow:     { dice: "1d6",  type: "ranged" },
  crossbow:     { dice: "1d8",  type: "ranged" },
  sling:        { dice: "1d4",  type: "ranged" },
  "holy water": { dice: "2d6",  type: "ranged" }, // only harms undead and demons
};
const SIMPLE = ["dagger", "quarterstaff", "mace", "spear", "handaxe", "club", "light crossbow", "crossbow", "sling", "shortbow"];
const ALL_WEAPONS = Object.keys(WEAPONS);

// Spells. kind: attack (spell attack roll), save (the target resists), heal, or effect (no roll).
export const SPELLS = {
  "Arcane Bolt":      { cls: "Wizard", cantrip: true, kind: "attack", dice: "1d10", desc: "A dart of force at one target within 120 ft." },
  "Spark":            { cls: "Wizard", cantrip: true, kind: "effect", desc: "Light a candle, torch or small fire, or make an object glow for an hour." },
  "Flame Burst":      { cls: "Wizard", kind: "save", save: "DEX", dice: "3d6", half: true, desc: "Fire fills a 15-ft cone. Half damage on a successful save." },
  "Sleep Charm":      { cls: "Wizard", kind: "save", save: "WIS", desc: "One creature within 60 ft falls asleep for an hour on a failed save. It wakes early if hurt or shaken awake." },
  "Warding Shield":   { cls: "Wizard", kind: "effect", ward: 5, desc: "A shimmering barrier gives you +5 AC until the end of the current encounter (or a rest)." },
  "Unseen Hand":      { cls: "Wizard", cantrip: true, kind: "effect", desc: "For a minute, move, lift or carry an object up to 10 lb within 30 ft: pull a lever, fetch a key, open a door from afar." },
  "Mend":             { cls: "Wizard", cantrip: true, kind: "effect", desc: "Repair one small break: a snapped rope, a torn page, a cracked key." },
  "Read Any Script":  { cls: "Wizard", kind: "effect", desc: "For an hour, you can read any written language, code or cipher." },
  "Sense the Arcane": { cls: "Wizard", kind: "effect", desc: "For 10 minutes, sense magic within 30 ft, and your Arcana checks about it have advantage." },
  "Open Lock":        { cls: "Wizard", kind: "effect", desc: "One lock, bar or seal opens, with a loud click heard 300 ft away." },
  "Drifting Fall":    { cls: "Wizard", kind: "effect", desc: "Cast as you fall: you and up to four others drift down safely." },
  "Borrowed Face":    { cls: "Wizard", kind: "effect", desc: "For an hour you look and sound like another person. A suspicious observer can see through it with an Investigation check against your spell save DC." },
  "Fog Veil":         { cls: "Wizard", kind: "effect", desc: "A 20-ft cloud of fog hides everything in it for 10 minutes. You have advantage on Stealth to slip away." },
  "Clinging Step":    { cls: "Wizard", kind: "effect", desc: "For 10 minutes you can climb walls and ceilings as easily as walking." },
  "Radiant Flame":    { cls: "Cleric", cantrip: true, kind: "save", save: "DEX", dice: "1d8", desc: "Holy light falls on one creature within 60 ft. No damage on a successful save." },
  "Light":            { cls: "Cleric", cantrip: true, kind: "effect", desc: "An object you touch sheds bright light for an hour." },
  "Healing Touch":    { cls: "Cleric", kind: "heal", dice: "1d8", desc: "Heal a creature you touch." },
  "Blessing":         { cls: "Cleric", kind: "effect", desc: "Up to three allies (you included) add 1d4 to attack rolls and saving throws for a minute." },
  "Guiding Word":     { cls: "Cleric", cantrip: true, kind: "effect", desc: "A prayer over an ally (or yourself): add 1d4 to one check within the next minute." },
  "Steady the Dying": { cls: "Cleric", cantrip: true, kind: "effect", revive: true, desc: "A prayer over a creature at 0 hit points: it stops dying and wakes with 1 hit point." },
  "Sanctuary":        { cls: "Cleric", kind: "effect", desc: "For a minute, anyone who tries to attack the protected creature must first succeed on a Wisdom save against your spell save DC, or choose another target. It ends if the protected creature attacks." },
  "Cleansing Prayer": { cls: "Cleric", kind: "effect", desc: "End one poison, disease, or condition such as blindness or deafness, on a creature you touch." },
  "Bless Water":      { cls: "Cleric", kind: "effect", item: "Holy water (flask)", desc: "Bless a flask of water. Thrown, it deals 2d6 damage to undead and demons, and does nothing to anything else." },
  "Hallowed Ground":  { cls: "Cleric", kind: "effect", desc: "For an hour, undead and demons can't willingly enter a 10-ft circle around where you pray: a safe place to rest." },
  "Sense the Unholy": { cls: "Cleric", kind: "effect", desc: "For 10 minutes, sense undead, demons and desecrated places within 30 ft." },
  "Ward of Truth":    { cls: "Cleric", kind: "save", save: "CHA", desc: "For 10 minutes, a creature in a 15-ft circle who fails the save can't deliberately lie. It can still refuse to answer, or choose its words carefully." },
  "Prayer for Counsel": { cls: "Cleric", kind: "effect", desc: "Once a day, ask whether a course of action will lead to good or to harm. The answer comes as a word or an image, a hint rather than the whole truth." },
  "Mocking Word":     { cls: "Bard", cantrip: true, kind: "save", save: "WIS", dice: "1d4", desc: "A cutting insult laced with magic. On a failed save the target also has disadvantage on its next attack." },
  "Minor Illusion":   { cls: "Bard", cantrip: true, kind: "effect", desc: "Create a sound or a small still image for a minute." },
  "Healing Song":     { cls: "Bard", kind: "heal", dice: "1d6", desc: "A few notes heal a creature you can see within 60 ft." },
  "Dissonant Chord":  { cls: "Bard", kind: "save", save: "WIS", dice: "3d6", half: true, desc: "A painful discord in one creature's mind. Half damage on a successful save." },
  "Marked Prey":      { cls: "Ranger", kind: "effect", desc: "Mark one creature for an hour: your weapon hits on it deal an extra 1d6 damage." },
  "Nature's Mending": { cls: "Ranger", kind: "heal", dice: "1d8", desc: "Heal a creature you touch." },
};

export const CLASSES = {
  Fighter: { hitDie: 10, ac: 16, items: ["Longsword", "Shield", "Chain shirt", "Backpack", "Rations (5 days)", "Torch x3"], gold: 15,
    skills: ["Athletics", "Intimidation", "Perception"], saves: ["STR", "CON"], weapons: ALL_WEAPONS,
    features: ["Second Wind"] },
  Rogue:   { hitDie: 8, ac: 14, items: ["Short sword", "Dagger x2", "Leather armour", "Thieves' tools", "Hooded cloak", "Rope (50 ft)"], gold: 20,
    skills: ["Stealth", "Sleight of Hand", "Acrobatics", "Deception"], saves: ["DEX", "INT"], weapons: [...SIMPLE, "short sword", "rapier", "scimitar"],
    features: ["Sneak Attack"] },
  Wizard:  { hitDie: 6, ac: 11, items: ["Quarterstaff", "Spellbook", "Component pouch", "Ink and quill", "Robes", "Candles x5"], gold: 10,
    skills: ["Arcana", "History", "Investigation"], saves: ["INT", "WIS"], weapons: ["dagger", "quarterstaff", "sling", "light crossbow", "crossbow", "club"],
    casting: "INT", slots: "full" },
  Cleric:  { hitDie: 8, ac: 16, items: ["Mace", "Shield", "Scale mail", "Holy symbol", "Prayer book", "Healer's kit"], gold: 12,
    skills: ["Religion", "Medicine", "Insight"], saves: ["WIS", "CHA"], weapons: [...SIMPLE, "holy water"],
    casting: "WIS", slots: "full" },
  Ranger:  { hitDie: 10, ac: 14, items: ["Longbow", "Arrows x20", "Short sword", "Leather armour", "Hunting trap", "Bedroll"], gold: 12,
    skills: ["Survival", "Perception", "Nature", "Stealth"], saves: ["STR", "DEX"], weapons: ALL_WEAPONS,
    casting: "WIS", slots: "half" },
  Bard:    { hitDie: 8, ac: 13, items: ["Rapier", "Lute", "Leather armour", "Fine clothes", "Letter of introduction", "Wine skin"], gold: 18,
    skills: ["Persuasion", "Performance", "Deception", "Insight"], saves: ["DEX", "CHA"], weapons: [...SIMPLE, "short sword", "rapier", "scimitar"],
    casting: "CHA", slots: "full" },
};

// Solo play. There's one hero, not a party, so each adventure has a difficulty that sets how
// many luck points the hero has and whether reaching 0 HP can kill them. (The enemies the
// Game Master is told to use for each difficulty are in prompt.js.)
export const DIFFICULTIES = {
  gentle:   { label: "Gentle: forgiving fights, 4 luck points, defeat is never death", luck: 4, death: false },
  standard: { label: "Standard: real danger, 3 luck points, defeat is a setback, not death", luck: 3, death: false },
  hard:     { label: "Hard: tough fights, 2 luck points, a hero at 0 HP can die", luck: 2, death: true },
};
// The Game Master's guide to enemy numbers for a lone hero at their starting level, by difficulty.
// Hard is the ordinary guide for a party; Gentle and Standard are cut down for one hero.
// [kind, AC, HP (0: drops at the first hit), to hit, damage, saves]
export const ENEMY_GUIDE = {
  gentle: [
    ["Minion (a thug, a wolf, a cultist)", 11, 0, 2, "1d4+1", 0],
    ["Average (a soldier, a guard)", 12, 9, 3, "1d6+1", 0],
    ["Tough (an ogre, a veteran)", 13, 18, 4, "1d8+2", 2],
    ["Boss (one attack a turn and one special trick)", 14, 35, 5, "1d10+2", 3],
  ],
  standard: [
    ["Minion (a thug, a wolf, a cultist)", 12, 0, 3, "1d6", 0],
    ["Average (a soldier, a guard)", 13, 12, 4, "1d8+1", 1],
    ["Tough (an ogre, a veteran)", 14, 25, 5, "2d6+2", 2],
    ["Boss (one attack a turn plus a special trick: a shove, a spell, a summoned minion)", 15, 45, 6, "2d6+3", 3],
  ],
  hard: [
    ["Weak (a wolf, a thug)", 12, 7, 3, "1d6+1", 0],
    ["Average (a soldier)", 14, 15, 4, "1d8+2", 1],
    ["Tough (an ogre, a veteran)", 15, 35, 5, "2d6+3", 3],
    ["Boss (two attacks a turn)", 16, 60, 6, "2d8+4", 4],
  ],
};

export const difficultyOf = (setup) => (DIFFICULTIES[setup?.difficulty] ? setup.difficulty : "standard");

export const FEATURES = {
  "Second Wind": { desc: "Once per short rest, regain 1d10 + your level HP." },
  "Extra Attack": { desc: "When you attack on your turn, you attack twice." },
  "Sneak Attack": { desc: "Once per turn, extra damage with a finesse or ranged weapon when you have advantage or an ally is next to the target." },
};

// ---------- dice ----------
export function d(sides) {
  // crypto gives fair, unbiased rolls
  const buf = new Uint32Array(1);
  const limit = Math.floor(0xffffffff / sides) * sides;
  do { crypto.getRandomValues(buf); } while (buf[0] >= limit);
  return (buf[0] % sides) + 1;
}

export const mod = (score) => Math.floor((score - 10) / 2);
export const fmtMod = (n) => (n >= 0 ? `+${n}` : `${n}`);
export const profBonus = (level) => 2 + Math.floor((Math.max(1, level) - 1) / 4);

export function rollAbilityScores() {
  return STATS.map(() => {
    const r = [d(6), d(6), d(6), d(6)].sort((a, b) => a - b);
    return r[1] + r[2] + r[3];
  });
}

// Parses dice notation like "1d20+3", "2d6", "d8-1", "3d6+1d4+2".
const TERM = /([+-]?)\s*(?:(\d*)d(\d+)|(\d+))/gi;
export function parseDice(notation) {
  const s = String(notation).replace(/\s+/g, "");
  if (!/^[+-]?(\d*d\d+|\d+)([+-](\d*d\d+|\d+))*$/i.test(s)) return null;
  const terms = [];
  for (const m of s.matchAll(TERM)) {
    const sign = m[1] === "-" ? -1 : 1;
    if (m[3]) {
      const count = m[2] === "" ? 1 : Number(m[2]);
      const sides = Number(m[3]);
      if (count < 1 || count > 50 || sides < 2 || sides > 1000) return null;
      terms.push({ sign, count, sides });
    } else {
      terms.push({ sign, flat: Number(m[4]) });
    }
  }
  return terms.length ? terms : null;
}

// Rolls dice. With advantage/disadvantage, a lone d20 is rolled twice.
// crit doubles the number of every die rolled (not flat bonuses).
export function rollDice(notation, advantage = "none", { crit = false } = {}) {
  const terms = parseDice(notation);
  if (!terms) return null;
  const dice = [];
  let total = 0, dropped = null, natural = null;
  for (const t of terms) {
    if (t.flat !== undefined) { total += t.sign * t.flat; continue; }
    if (t.sides === 20 && t.count === 1 && advantage !== "none" && advantage) {
      const a = d(20), b = d(20);
      const keep = advantage === "advantage" ? Math.max(a, b) : Math.min(a, b);
      dropped = keep === a ? b : a;
      dice.push(keep); natural ??= keep;
      total += t.sign * keep;
      continue;
    }
    for (let i = 0; i < t.count * (crit ? 2 : 1); i++) {
      const r = d(t.sides); dice.push(r); total += t.sign * r;
      if (t.sides === 20 && t.count === 1) natural ??= r;
    }
  }
  return { notation: String(notation), dice, dropped, total, natural };
}

// ---------- characters ----------
export function slotsMax(ch) {
  const kind = CLASSES[ch.cls]?.slots;
  if (kind === "full") return Math.min(ch.level + 1, 9);
  if (kind === "half") return Math.ceil(ch.level / 2);
  return 0;
}

const classSpells = (cls) => Object.keys(SPELLS).filter((s) => SPELLS[s].cls === cls);

// Fills in anything a character saved by an older version of the game is missing.
export function ensureCharacter(ch, setup) {
  const c = CLASSES[ch.cls] ?? CLASSES.Fighter;
  ch.skills ??= [...c.skills];
  ch.saves ??= [...c.saves];
  ch.spells = [...new Set([...(ch.spells ?? []), ...classSpells(ch.cls)])]; // every spell of their class, new ones included
  ch.features ??= [...(c.features ?? [])];
  ch.slotsUsed ??= 0;
  ch.featuresUsed ??= {};
  ch.ward ??= 0;
  ch.notes ??= [];
  // Luck points follow the adventure's difficulty (setup), which the player can change in Settings;
  // adventures from before luck existed play as Standard.
  if (setup) ch.luckMax = DIFFICULTIES[difficultyOf(setup)].luck + luckBonus(ch);
  ch.luckMax ??= DIFFICULTIES.standard.luck + luckBonus(ch);
  ch.luckUsed ??= 0;
  ch.milestones ??= 0;
  ensureLevels(ch);
  ensureJournal(ch);
  ensurePlaces(ch);
  ensureCompanions(ch);
  return ch;
}

export const luckLeft = (ch) => Math.max(0, (ch.luckMax ?? 0) - (ch.luckUsed ?? 0));

// level: the starting level (1 to 5). Levels above 1 add the average of the hit die each,
// so a hero who starts higher isn't let down by a bad roll before play begins.
export function makeCharacter({ name, cls, concept, scores, level = 1, difficulty = "standard" }) {
  const c = CLASSES[cls];
  const stats = Object.fromEntries(STATS.map((s, i) => [s, scores[i]]));
  const lvl = Math.min(5, Math.max(1, Math.floor(level) || 1));
  const perLevel = Math.max(1, c.hitDie / 2 + 1 + mod(stats.CON));
  const maxHp = Math.max(1, c.hitDie + mod(stats.CON)) + (lvl - 1) * perLevel;
  const dexBonus = cls === "Rogue" || cls === "Ranger" || cls === "Bard" ? Math.min(2, mod(stats.DEX)) : 0;
  return ensureCharacter({
    name, cls, concept, level: lvl, stats,
    maxHp, hp: maxHp, ac: c.ac + dexBonus,
    gold: c.gold, inventory: [...c.items], notes: [],
    luckMax: (DIFFICULTIES[difficulty] ?? DIFFICULTIES.standard).luck, luckUsed: 0,
  });
}

// Finds the weapon an item is ("Dagger x2" → dagger). Unknown items are improvised weapons.
export function weaponFor(item) {
  const lower = String(item).toLowerCase();
  const key = Object.keys(WEAPONS).find((k) => lower.includes(k));
  return key ? { key, ...WEAPONS[key] } : { key: null, dice: "1d4", type: "melee", improvised: true };
}

export function attackStats(ch, item) {
  const w = weaponFor(item);
  const ability = w.type === "ranged" ? "DEX" : w.type === "finesse" ? (mod(ch.stats.DEX) > mod(ch.stats.STR) ? "DEX" : "STR") : "STR";
  const proficient = !!w.key && (CLASSES[ch.cls]?.weapons ?? []).includes(w.key);
  const abil = mod(ch.stats[ability]);
  const prof = proficient ? profBonus(ch.level) : 0;
  return { ...w, ability, abil, prof, toHit: abil + prof, damage: `${w.dice}${abil ? fmtMod(abil) : ""}` };
}

export const sneakDice = (ch) => `${Math.ceil(ch.level / 2)}d6`;
export const castMod = (ch) => (CLASSES[ch.cls]?.casting ? mod(ch.stats[CLASSES[ch.cls].casting]) : 0);
export const spellDc = (ch) => 8 + profBonus(ch.level) + castMod(ch);
export const spellAttack = (ch) => profBonus(ch.level) + castMod(ch);

// Cantrips grow stronger at levels 5 and 11.
export function spellDice(ch, spell) {
  const s = SPELLS[spell];
  if (!s.dice || !s.cantrip) return s.dice;
  const mult = ch.level >= 11 ? 3 : ch.level >= 5 ? 2 : 1;
  const [n, sides] = s.dice.split("d");
  return `${Number(n) * mult}d${sides}`;
}

export function weaponsCarried(ch) {
  const items = ch.inventory.filter((i) => weaponFor(i).key);
  return items.length ? items : ["Unarmed strike"];
}

export function skillBonus(ch, skill) {
  return mod(ch.stats[SKILLS[skill]]) + (ch.skills.includes(skill) ? profBonus(ch.level) : 0);
}

// One level gained: a roll of the hit die + CON modifier (at least 1) on maximum hit points.
function gainLevel(ch) {
  ensureLevels(ch);
  const gain = Math.max(1, d(CLASSES[ch.cls].hitDie) + mod(ch.stats.CON)) + hpPerLevelBonus(ch);
  ch.level += 1; ch.maxHp += gain; ch.hp += gain;
  return [`Level ${ch.level}! Max HP +${gain}`, ...levelGains(ch)];
}

/** Adds milestone points (progress.js) and any levels they make. Returns lines for the story log. */
export function awardMilestone(ch, points, reason) {
  ch.milestones ??= 0;
  const why = String(reason ?? "").trim().replace(/\s+/g, " ").slice(0, 120);
  if (ch.level >= MAX_LEVEL) { ch.milestones = 0; return [`Milestone: ${why} (level ${MAX_LEVEL} is the highest)`]; }
  ch.milestones += points;
  const levels = [];
  while (ch.milestones >= POINTS_PER_LEVEL && ch.level < MAX_LEVEL) { ch.milestones -= POINTS_PER_LEVEL; levels.push(...gainLevel(ch)); }
  if (ch.level >= MAX_LEVEL) ch.milestones = 0;
  return [`Milestone +${points}: ${why} (${progressText(ch)})`, ...levels];
}

// Applies an update_character tool call to the sheet; returns a list of plain-text changes.
export function applyUpdate(ch, u) {
  const changes = [];
  if (Number.isInteger(u.hp_change) && u.hp_change !== 0) {
    const before = ch.hp;
    ch.hp = Math.max(0, Math.min(ch.maxHp, ch.hp + u.hp_change));
    changes.push(`HP ${before} → ${ch.hp}`);
  }
  if (Number.isInteger(u.gold_change) && u.gold_change !== 0) {
    const before = ch.gold;
    ch.gold = Math.max(0, ch.gold + u.gold_change);
    changes.push(`Gold ${before} → ${ch.gold}`);
  }
  for (const item of u.remove_items ?? []) {
    const i = ch.inventory.findIndex((x) => x.toLowerCase() === String(item).toLowerCase());
    if (i >= 0) { ch.inventory.splice(i, 1); changes.push(`Lost: ${item}`); }
  }
  for (const item of u.add_items ?? []) {
    ch.inventory.push(String(item).slice(0, 80));
    changes.push(`Gained: ${item}`);
  }
  if (u.note) { ch.notes.push(String(u.note).slice(0, 200)); changes.push(`Noted: ${u.note}`); }
  if (u.end_encounter && ch.ward) {
    ch.ward = 0;
    changes.push("The encounter is over: Warding Shield fades");
  }
  if (u.rest) restCompanions(ch, u.rest); // companions heal and get their talents back too
  if (u.rest === "short") {
    const before = ch.hp;
    const heal = Math.max(1, d(CLASSES[ch.cls].hitDie) + mod(ch.stats.CON));
    ch.hp = Math.min(ch.maxHp, ch.hp + heal);
    ch.featuresUsed = {};
    ch.ward = 0;
    changes.push(`Short rest: HP ${before} → ${ch.hp}${ch.features.includes("Second Wind") ? ", Second Wind ready" : ""}`);
  } else if (u.rest === "long") {
    ch.hp = ch.maxHp; ch.slotsUsed = 0; ch.featuresUsed = {}; ch.ward = 0; ch.luckUsed = 0;
    changes.push(`Long rest: HP ${ch.hp}/${ch.maxHp}${slotsMax(ch) ? `, ${slotsMax(ch)} spell slots restored` : ""}${ch.luckMax ? `, ${ch.luckMax} luck points` : ""}`);
  }
  return changes;
}

// The character sheet as the Game Master reads it.
export function sheetText(ch) {
  ensureCharacter(ch);
  const p = profBonus(ch.level);
  const stats = STATS.map((s) => `${s} ${ch.stats[s]} (${fmtMod(mod(ch.stats[s]))})`).join(", ");
  const attacks = weaponsCarried(ch).map((w) => {
    const a = attackStats(ch, w);
    return `${w}: ${fmtMod(a.toHit)} to hit, ${a.damage} damage${a.prof ? "" : " (not proficient)"}`;
  }).join("; ");
  const spells = ch.spells.map((s) => `${s}${SPELLS[s].cantrip ? " (cantrip)" : ""}`).join(", ");
  const features = ch.features.map((f) => f === "Sneak Attack" ? `Sneak Attack (${sneakDice(ch)})` : `${f}${ch.featuresUsed[f] ? " (used)" : ""}`).join(", ");
  return [
    `${ch.name}, level ${ch.level} ${ch.cls}${ch.concept ? ` (${ch.concept})` : ""}; ${progressText(ch)}`,
    `HP ${ch.hp}/${ch.maxHp}, AC ${ch.ac}${ch.ward ? ` (+${ch.ward} Warding Shield until this encounter ends)` : ""}, gold ${ch.gold}, proficiency bonus ${fmtMod(p)}, luck points ${luckLeft(ch)}/${ch.luckMax ?? 0}`,
    `Abilities: ${stats}`,
    `Trained skills: ${ch.skills.map((s) => `${s} ${fmtMod(skillBonus(ch, s))}`).join(", ")}. Trained saving throws: ${ch.saves.join(", ")}`,
    `Attacks: ${attacks}`,
    ch.spells.length ? `Spells (${STAT_NAMES[CLASSES[ch.cls].casting]}, save DC ${spellDc(ch)}, spell attack ${fmtMod(spellAttack(ch))}): ${spells}. Spell slots left: ${slotsMax(ch) - ch.slotsUsed}/${slotsMax(ch)}` : "",
    features ? `Features: ${features}` : "",
    `Inventory: ${ch.inventory.join(", ") || "nothing"}`,
    ch.notes.length ? `Notes: ${ch.notes.join("; ")}` : "",
    levelsText(ch),
    companionsText(ch, p),
    journalText(ch),
    placesText(ch),
  ].filter(Boolean).join("\n");
}
