// Game rules that live in code, so the AI can't fudge them.

export const STATS = ["STR", "DEX", "CON", "INT", "WIS", "CHA"];

export const CLASSES = {
  Fighter: { hitDie: 10, ac: 16, items: ["Longsword", "Shield", "Chain shirt", "Backpack", "Rations (5 days)", "Torch x3"], gold: 15 },
  Rogue:   { hitDie: 8,  ac: 14, items: ["Short sword", "Dagger x2", "Leather armour", "Thieves' tools", "Hooded cloak", "Rope (50 ft)"], gold: 20 },
  Wizard:  { hitDie: 6,  ac: 11, items: ["Quarterstaff", "Spellbook", "Component pouch", "Ink and quill", "Robes", "Candles x5"], gold: 10 },
  Cleric:  { hitDie: 8,  ac: 16, items: ["Mace", "Shield", "Scale mail", "Holy symbol", "Prayer book", "Healer's kit"], gold: 12 },
  Ranger:  { hitDie: 10, ac: 14, items: ["Longbow", "Arrows x20", "Short sword", "Leather armour", "Hunting trap", "Bedroll"], gold: 12 },
  Bard:    { hitDie: 8,  ac: 13, items: ["Rapier", "Lute", "Leather armour", "Fine clothes", "Letter of introduction", "Wine skin"], gold: 18 },
};

export function d(sides) {
  // crypto gives fair, unbiased rolls
  const buf = new Uint32Array(1);
  const limit = Math.floor(0xffffffff / sides) * sides;
  do { crypto.getRandomValues(buf); } while (buf[0] >= limit);
  return (buf[0] % sides) + 1;
}

export const mod = (score) => Math.floor((score - 10) / 2);
export const fmtMod = (n) => (n >= 0 ? `+${n}` : `${n}`);

export function rollAbilityScores() {
  return STATS.map(() => {
    const r = [d(6), d(6), d(6), d(6)].sort((a, b) => a - b);
    return r[1] + r[2] + r[3];
  });
}

export function makeCharacter({ name, cls, concept, scores }) {
  const c = CLASSES[cls];
  const stats = Object.fromEntries(STATS.map((s, i) => [s, scores[i]]));
  const maxHp = Math.max(1, c.hitDie + mod(stats.CON));
  const dexBonus = cls === "Rogue" || cls === "Ranger" || cls === "Bard" ? Math.min(2, mod(stats.DEX)) : 0;
  return {
    name, cls, concept, level: 1, stats,
    maxHp, hp: maxHp, ac: c.ac + dexBonus,
    gold: c.gold, inventory: [...c.items], notes: [],
  };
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
export function rollDice(notation, advantage = "none") {
  const terms = parseDice(notation);
  if (!terms) return null;
  const dice = [];
  let total = 0, dropped = null;
  for (const t of terms) {
    if (t.flat !== undefined) { total += t.sign * t.flat; continue; }
    if (t.sides === 20 && t.count === 1 && advantage !== "none") {
      const a = d(20), b = d(20);
      const keep = advantage === "advantage" ? Math.max(a, b) : Math.min(a, b);
      dropped = keep === a ? b : a;
      dice.push(keep);
      total += t.sign * keep;
      continue;
    }
    for (let i = 0; i < t.count; i++) { const r = d(t.sides); dice.push(r); total += t.sign * r; }
  }
  return { notation: String(notation), dice, dropped, total };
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
  if (Number.isInteger(u.level_up) && u.level_up > 0) {
    for (let i = 0; i < u.level_up; i++) {
      const gain = Math.max(1, d(CLASSES[ch.cls].hitDie) + mod(ch.stats.CON));
      ch.level += 1; ch.maxHp += gain; ch.hp += gain;
      changes.push(`Level ${ch.level}! Max HP +${gain}`);
    }
  }
  return changes;
}

export function sheetText(ch) {
  const stats = STATS.map((s) => `${s} ${ch.stats[s]} (${fmtMod(mod(ch.stats[s]))})`).join(", ");
  return [
    `${ch.name}, level ${ch.level} ${ch.cls}${ch.concept ? ` (${ch.concept})` : ""}`,
    `HP ${ch.hp}/${ch.maxHp}, AC ${ch.ac}, gold ${ch.gold}`,
    `Abilities: ${stats}`,
    `Inventory: ${ch.inventory.join(", ") || "nothing"}`,
    ch.notes.length ? `Notes: ${ch.notes.join("; ")}` : "",
  ].filter(Boolean).join("\n");
}
