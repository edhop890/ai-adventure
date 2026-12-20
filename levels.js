// What each level gives beyond the numbers (stage 1 of the levelling plan).
// - At GROWTH_LEVELS the player chooses: +2 to one ability, +1 to two, or a Talent.
// - Fighting classes gain Extra Attack at level 5.
// The player makes choices in a dialog (levelup.js); the Game Master hears about them in the
// next turn's sheet (ch.news) and narrates how the hero came by them.
// Everything lives on the character record, so Undo and Regenerate put it back with the sheet.

export const GROWTH_LEVELS = [4, 8];
export const MAX_SCORE = 20;
const ABILITIES = ["STR", "DEX", "CON", "INT", "WIS", "CHA"];
const ABILITY_NAMES = { STR: "Strength", DEX: "Dexterity", CON: "Constitution", INT: "Intelligence", WIS: "Wisdom", CHA: "Charisma" };
const mod = (score) => Math.floor((score - 10) / 2);

// Class features gained automatically at a level: {class: {level: feature}}.
export const CLASS_LEVEL_FEATURES = {
  Fighter: { 5: "Extra Attack" },
  Ranger: { 5: "Extra Attack" },
};

// short: what the Game Master reads on the sheet; desc: what the player reads.
export const TALENTS = {
  Tough: { short: "+1 max HP per level", desc: "+1 maximum hit point for every level you have, now and as you gain more." },
  Lucky: { short: "+1 luck point", desc: "One more luck point, coming back after a long rest like the others." },
  "Keen-Eyed": { short: "advantage on spotting hidden things and traps", desc: "Advantage on checks to spot hidden things, people and traps." },
  Linguist: { short: "speaks and reads three more languages", desc: "You speak and read three more languages of this world." },
  "Field Medic": { short: "once per short rest, tend a wounded ally or yourself: 1d6 + level HP", desc: "Once per short rest, tend a wounded companion or yourself: they regain 1d6 + your level hit points. Ask the Game Master to use it." },
  Rider: { short: "advantage on riding and handling animals; never thrown in a fight", desc: "Advantage on riding and handling animals, and you can't be thrown from your mount in a fight." },
  "Well-Connected": { short: "knows someone useful in every town", desc: "In every town you know, or can quickly find, someone useful: a fence, a clerk, an old friend." },
};

export function ensureLevels(ch) {
  ch.growth ??= {};
  ch.talents ??= [];
  ch.news ??= [];
  // Class features for the levels already reached (old saves, and heroes who start higher).
  for (const [lvl, f] of Object.entries(CLASS_LEVEL_FEATURES[ch.cls] ?? {})) {
    if (ch.level >= Number(lvl) && !ch.features?.includes(f)) (ch.features ??= []).push(f);
  }
  return ch;
}

/** Levels reached whose growth choice hasn't been made yet, lowest first. */
export const pendingGrowth = (ch) => GROWTH_LEVELS.filter((l) => l <= (ch.level ?? 1) && !ch.growth?.[l]);

/** Lines for the story log when a level is gained: features gained and choices waiting. */
export function levelGains(ch) {
  const out = [];
  const f = CLASS_LEVEL_FEATURES[ch.cls]?.[ch.level];
  if (f && !ch.features.includes(f)) { ch.features.push(f); out.push(`New feature: ${f}`); ch.news.push(`Reached level ${ch.level}: gained ${f}.`); }
  if (GROWTH_LEVELS.includes(ch.level)) out.push(`Level ${ch.level} brings a choice: open it from your sheet`);
  return out;
}

/** Extra hit points per level from Talents (Tough). */
export const hpPerLevelBonus = (ch) => (ch.talents?.includes("Tough") ? 1 : 0);
/** Extra luck points from Talents (Lucky). */
export const luckBonus = (ch) => (ch.talents?.includes("Lucky") ? 1 : 0);

/**
 * Applies the player's choice for a growth level. choice is one of:
 *   {kind: "ability", plus: {STR: 2}} or {kind: "ability", plus: {STR: 1, DEX: 1}}
 *   {kind: "talent", name: "Tough"}
 * Returns a short line describing it. Throws (changing nothing) if the choice isn't allowed.
 */
export function applyGrowth(ch, level, choice) {
  ensureLevels(ch);
  if (!pendingGrowth(ch).includes(level)) throw new Error(`There's no choice waiting for level ${level}.`);
  let line;
  if (choice?.kind === "ability") {
    const plus = Object.fromEntries(Object.entries(choice.plus ?? {}).filter(([, n]) => n > 0));
    const keys = Object.keys(plus), total = Object.values(plus).reduce((a, b) => a + b, 0);
    const shapeOk = total === 2 && (keys.length === 1 || (keys.length === 2 && keys.every((k) => plus[k] === 1)));
    if (!shapeOk || !keys.every((k) => ABILITIES.includes(k))) throw new Error("Choose +2 to one ability, or +1 to two different abilities.");
    for (const k of keys) if (ch.stats[k] + plus[k] > MAX_SCORE) throw new Error(`${ABILITY_NAMES[k]} can't go above ${MAX_SCORE}.`);
    const conBefore = mod(ch.stats.CON);
    for (const k of keys) ch.stats[k] += plus[k];
    const conGain = mod(ch.stats.CON) - conBefore; // a better Constitution modifier counts for every level
    if (conGain) { ch.maxHp += conGain * ch.level; ch.hp += conGain * ch.level; }
    line = keys.map((k) => `+${plus[k]} ${ABILITY_NAMES[k]} (now ${ch.stats[k]})`).join(", ") + (conGain ? `, max HP +${conGain * ch.level}` : "");
  } else if (choice?.kind === "talent") {
    const t = TALENTS[choice.name];
    if (!t) throw new Error("Choose one of the Talents.");
    if (ch.talents.includes(choice.name)) throw new Error(`You already have ${choice.name}.`);
    ch.talents.push(choice.name);
    if (choice.name === "Tough") { ch.maxHp += ch.level; ch.hp += ch.level; }
    if (choice.name === "Lucky") ch.luckMax = (ch.luckMax ?? 0) + 1;
    line = `Talent: ${choice.name}`;
  } else throw new Error("Choose an ability increase or a Talent.");
  ch.growth[level] = choice;
  ch.news.push(`Chose at level ${level}: ${line}.`);
  return line;
}

/** Talents and new features for the Game Master's copy of the sheet, plus news to narrate. */
export function levelsText(ch) {
  ensureLevels(ch);
  return [
    ch.talents.length ? `Talents: ${ch.talents.map((t) => `${t} (${TALENTS[t]?.short ?? ""}${t === "Field Medic" && ch.featuresUsed?.[t] ? ", used" : ""})`).join("; ")}` : "",
    ch.features.includes("Extra Attack") ? "Extra Attack: the hero attacks twice in each of their turns (two attack calls) when they take the attack action." : "",
    pendingGrowth(ch).length ? `A level-up choice is waiting for the player (level ${pendingGrowth(ch).join(", ")}): they make it from their sheet; don't decide it for them.` : "",
    ch.news.length ? `NEW SINCE LAST TURN (the player's choices; weave in briefly, at a fitting moment, how the hero came by them, without stopping the story): ${ch.news.join(" ")}` : "",
  ].filter(Boolean).join("\n");
}
