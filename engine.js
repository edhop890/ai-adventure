// Carries out the Game Master's tool calls against the character sheet.
// The AI names the action; this code picks the right stat, adds the bonuses and rolls.
// Each call returns {result} for the AI and {events} for the story log, or throws an
// Error whose message is sent back to the AI so it can correct itself.
import {
  STATS, STAT_NAMES, SKILLS, SPELLS, CLASSES, mod, fmtMod, profBonus, rollDice, parseDice,
  attackStats, sneakDice, castMod, spellDc, spellAttack, spellDice, slotsMax, applyUpdate,
  sheetText, ensureCharacter, luckLeft,
} from "./rules.js";
import { applyJournal } from "./journal.js";

const ADV = ["none", "advantage", "disadvantage"];
const str = (v, field, { optional = false } = {}) => {
  if (v === undefined || v === null || v === "") { if (optional) return undefined; throw new Error(`${field} is required.`); }
  return String(v).slice(0, 200);
};
const int = (v, field, { optional = false, min = -100, max = 100 } = {}) => {
  if (v === undefined || v === null || v === "") { if (optional) return undefined; throw new Error(`${field} is required.`); }
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${field} must be a whole number from ${min} to ${max}.`);
  return n;
};
const adv = (v) => { const a = v ?? "none"; if (!ADV.includes(a)) throw new Error("advantage must be none, advantage or disadvantage."); return a; };
const dice = (v, field) => {
  if (v === undefined || v === null || v === "") return undefined;
  if (!parseDice(v)) throw new Error(`${field} must be dice notation such as 1d6 or 2d4+1.`);
  return String(v);
};
// Luck: the player spends a point to tilt one roll their way. Their own roll goes from
// disadvantage to plain, or plain to advantage; an enemy's attack on them goes the other way.
// A point isn't spent when the roll is already as good as luck could make it.
function withLuck(ch, input, base, { enemy = false } = {}) {
  if (input.luck !== true) return { adv: base, spent: false };
  const better = enemy
    ? { advantage: "none", none: "disadvantage", disadvantage: "disadvantage" }
    : { disadvantage: "none", none: "advantage", advantage: "advantage" };
  if (better[base] === base) return { adv: base, spent: false };
  ch.luckUsed = (ch.luckUsed ?? 0) + 1;
  return { adv: better[base], spent: true };
}
const luckNote = (ch, L) => (L.spent ? `, 🍀 luck point spent (${luckLeft(ch)} left)` : "");

const findName = (list, name) => list.find((x) => x.toLowerCase() === String(name).trim().toLowerCase());

function hpChange(ch, delta) {
  const before = ch.hp;
  ch.hp = Math.max(0, Math.min(ch.maxHp, ch.hp + delta));
  return `HP ${before} → ${ch.hp}`;
}

// ---------- tools ----------

function check(ch, input) {
  const kind = str(input.kind, "kind");
  const name = str(input.name, "name");
  const dc = int(input.dc, "dc", { optional: true, min: 1, max: 40 });
  const bonusDice = dice(input.bonus_dice, "bonus_dice");
  let ability, prof = 0, label;
  if (kind === "skill") {
    const skill = findName(Object.keys(SKILLS), name);
    if (!skill) throw new Error(`Unknown skill "${name}". Skills: ${Object.keys(SKILLS).join(", ")}.`);
    ability = SKILLS[skill];
    if (ch.skills.includes(skill)) prof = profBonus(ch.level);
    label = skill;
  } else if (kind === "ability" || kind === "save") {
    ability = STATS.find((s) => s === name.toUpperCase() || STAT_NAMES[s].toLowerCase() === name.toLowerCase());
    if (!ability) throw new Error(`Unknown ability "${name}". Use STR, DEX, CON, INT, WIS or CHA.`);
    if (kind === "save" && ch.saves.includes(ability)) prof = profBonus(ch.level);
    label = `${STAT_NAMES[ability]} ${kind === "save" ? "save" : "check"}`;
  } else throw new Error("kind must be skill, ability or save.");

  const bonus = mod(ch.stats[ability]) + prof;
  const notation = `1d20${bonus ? fmtMod(bonus) : ""}${bonusDice ? `+${bonusDice}` : ""}`;
  const L = withLuck(ch, input, adv(input.advantage));
  const r = rollDice(notation, L.adv);
  const outcome = dc === undefined ? undefined : r.total >= dc ? "success" : "failure";
  const detail = `${ability} ${fmtMod(mod(ch.stats[ability]))}${prof ? `, trained ${fmtMod(prof)}` : ""}${bonusDice ? `, ${bonusDice}` : ""}${luckNote(ch, L)}`;
  return {
    result: { total: r.total, natural_d20: r.natural, dc, outcome, ...(L.spent ? { luck_left: luckLeft(ch) } : {}) },
    events: [{ kind: "roll", reason: `${str(input.reason, "reason", { optional: true }) ?? `${ch.name}: ${label}`}`, ...r, dc, outcome, advantage: L.adv, detail }],
  };
}

function attack(ch, input) {
  const weaponName = str(input.weapon, "weapon");
  const target = str(input.target, "target");
  const ac = int(input.target_ac, "target_ac", { min: 1, max: 30 });
  const extra = dice(input.extra_damage, "extra_damage");
  const bonusDice = dice(input.bonus_dice, "bonus_dice");
  const unarmed = /unarmed|fist|punch|kick/i.test(weaponName);
  const item = unarmed ? "Unarmed strike" : ch.inventory.find((i) => i.toLowerCase().includes(weaponName.toLowerCase()) || weaponName.toLowerCase().includes(i.toLowerCase().replace(/\s*x\d+$/, "")));
  if (!item) throw new Error(`${ch.name} isn't carrying "${weaponName}". Inventory: ${ch.inventory.join(", ")}. Use "Unarmed strike" for fists.`);

  const a = unarmed
    ? { ability: "STR", abil: mod(ch.stats.STR), prof: profBonus(ch.level), toHit: mod(ch.stats.STR) + profBonus(ch.level), dice: "1", type: "melee" }
    : attackStats(ch, item);
  const notation = `1d20${a.toHit ? fmtMod(a.toHit) : ""}${bonusDice ? `+${bonusDice}` : ""}`;
  const L = withLuck(ch, input, adv(input.advantage));
  const r = rollDice(notation, L.adv);
  const crit = r.natural === 20;
  const hit = crit || (r.natural !== 1 && r.total >= ac);
  const detail = `${a.ability} ${fmtMod(a.abil)}${a.prof ? `, proficiency ${fmtMod(a.prof)}` : ", not proficient"}${a.improvised ? ", improvised weapon" : ""}${bonusDice ? `, ${bonusDice}` : ""}`
    + (crit ? ", natural 20: critical hit!" : r.natural === 1 ? ", natural 1: automatic miss" : "") + luckNote(ch, L);
  const ev = { kind: "roll", reason: `${ch.name} attacks ${target} with ${item}`, ...r, dc: ac, dcLabel: "AC", outcome: hit ? "hit" : "miss", advantage: L.adv, detail };
  const result = { hit, critical: crit, attack_total: r.total, natural_d20: r.natural, ...(L.spent ? { luck_left: luckLeft(ch) } : {}) };

  if (hit) {
    let dmgNotation = a.dice + (a.abil ? fmtMod(a.abil) : "");
    const parts = [];
    if (input.sneak_attack) {
      if (!ch.features.includes("Sneak Attack")) throw new Error(`${ch.name} doesn't have Sneak Attack.`);
      if (a.type === "melee") throw new Error("Sneak Attack needs a finesse or ranged weapon.");
      dmgNotation += `+${sneakDice(ch)}`; parts.push(`Sneak Attack ${sneakDice(ch)}`);
    }
    if (extra) { dmgNotation += `+${extra}`; parts.push(`${extra} extra`); }
    const dmg = rollDice(dmgNotation, "none", { crit });
    dmg.total = Math.max(1, dmg.total);
    if (crit) parts.push("critical: dice doubled");
    ev.damage = { ...dmg, label: parts.join(", ") };
    result.damage = dmg.total;
  }
  return { result, events: [ev] };
}

function enemyAttack(ch, input, ctx) {
  const attacker = str(input.attacker, "attacker");
  const bonus = int(input.attack_bonus, "attack_bonus", { min: -5, max: 20 });
  const damage = dice(input.damage, "damage");
  if (!damage) throw new Error("damage is required, as dice notation such as 1d6+2.");
  const ward = ch.ward || 0;
  const ac = ch.ac + ward; // Warding Shield lasts the whole encounter
  const L = withLuck(ch, input, adv(input.advantage), { enemy: true });
  const r = rollDice(`1d20${bonus ? fmtMod(bonus) : ""}`, L.adv);
  const crit = r.natural === 20;
  const hit = crit || (r.natural !== 1 && r.total >= ac);
  const ev = { kind: "roll", reason: `${attacker} attacks ${ch.name}${input.reason ? ` (${String(input.reason).slice(0, 80)})` : ""}`, ...r, dc: ac, dcLabel: "AC", outcome: hit ? "hit" : "miss", advantage: L.adv,
    detail: `${ch.name}'s AC ${ch.ac}${ward ? ` +${ward} Warding Shield` : ""}${crit ? ", natural 20: critical hit!" : ""}${luckNote(ch, L)}` };
  const events = [ev];
  const result = { hit, critical: crit, attack_total: r.total, player_ac: ac };
  if (hit) {
    const dmg = rollDice(damage, "none", { crit });
    dmg.total = Math.max(1, dmg.total);
    ev.damage = { ...dmg, label: crit ? "critical: dice doubled" : "" };
    events.push({ kind: "change", changes: [hpChange(ch, -dmg.total)] });
    result.damage = dmg.total;
  }
  result.player_hp = `${ch.hp}/${ch.maxHp}`;
  if (ch.hp === 0) {
    result.player_status = ctx?.difficulty === "hard"
      ? "at 0 HP: unconscious and dying"
      : "at 0 HP: defeated, not dead. They drop, and the fight is lost: they wake captured, robbed, left for dead or rescued. Make it a real setback, then set HP to at least 1 with update_character";
  }
  return { result, events };
}

function useAbility(ch, input) {
  const name = str(input.name, "name");
  const target = str(input.target, "target", { optional: true });
  const feature = findName(ch.features, name);
  if (feature === "Second Wind") {
    if (ch.featuresUsed["Second Wind"]) throw new Error("Second Wind has already been used. It returns after a short or long rest.");
    ch.featuresUsed["Second Wind"] = true;
    const r = rollDice(`1d10+${ch.level}`);
    const change = hpChange(ch, r.total);
    return {
      result: { healed: r.total, hp: `${ch.hp}/${ch.maxHp}` },
      events: [{ kind: "roll", reason: `${ch.name} uses Second Wind`, ...r, detail: "healing" }, { kind: "change", changes: [change, "Second Wind used"] }],
    };
  }
  if (feature === "Sneak Attack") throw new Error("Sneak Attack isn't used on its own: set sneak_attack to true on an attack.");

  const spell = findName(ch.spells, name);
  if (!spell) {
    const known = [...ch.spells, ...ch.features.filter((f) => f !== "Sneak Attack")];
    throw new Error(`${ch.name} doesn't know "${name}". ${known.length ? `Known: ${known.join(", ")}.` : "They have no spells or usable features."}`);
  }
  const s = SPELLS[spell];
  const events = [];
  const changes = [];
  if (!s.cantrip) {
    const left = slotsMax(ch) - ch.slotsUsed;
    if (left <= 0) throw new Error(`No spell slots left, so ${spell} can't be cast. Slots come back after a long rest.`);
    ch.slotsUsed += 1;
    changes.push(`Spell slot used (${left - 1}/${slotsMax(ch)} left)`);
  }
  const ability = CLASSES[ch.cls].casting;
  const result = { spell, cast: true };
  const label = `${ch.name} casts ${spell}${target ? ` on ${target}` : ""}`;

  if (s.kind === "attack") {
    const ac = int(input.target_ac, "target_ac", { min: 1, max: 30 });
    const L = withLuck(ch, input, adv(input.advantage));
    const r = rollDice(`1d20${fmtMod(spellAttack(ch))}`, L.adv);
    const crit = r.natural === 20;
    const hit = crit || (r.natural !== 1 && r.total >= ac);
    const ev = { kind: "roll", reason: label, ...r, dc: ac, dcLabel: "AC", outcome: hit ? "hit" : "miss", advantage: L.adv,
      detail: `spell attack: ${ability} ${fmtMod(castMod(ch))}, proficiency ${fmtMod(profBonus(ch.level))}${crit ? ", critical hit!" : ""}${luckNote(ch, L)}` };
    Object.assign(result, { hit, critical: crit, attack_total: r.total });
    if (hit) { const dmg = rollDice(spellDice(ch, spell), "none", { crit }); ev.damage = { ...dmg, label: crit ? "critical: dice doubled" : "" }; result.damage = dmg.total; }
    events.push(ev);
  } else if (s.kind === "save") {
    const dc = spellDc(ch);
    const saveBonus = int(input.target_save_bonus, "target_save_bonus", { optional: true, min: -5, max: 15 }) ?? 0;
    const r = rollDice(`1d20${saveBonus ? fmtMod(saveBonus) : ""}`);
    const saved = r.total >= dc;
    const ev = { kind: "roll", reason: `${label}: ${STAT_NAMES[s.save]} save`, ...r, dc, outcome: saved ? "saved" : "failed",
      detail: `${ch.name}'s spell save DC ${dc} (8 + proficiency ${profBonus(ch.level)} + ${ability} ${fmtMod(castMod(ch))})` };
    Object.assign(result, { save_dc: dc, target_save: r.total, target_saved: saved });
    if (s.dice && (!saved || s.half)) {
      const dmg = rollDice(spellDice(ch, spell));
      const total = saved ? Math.floor(dmg.total / 2) : dmg.total;
      ev.damage = { ...dmg, total, label: saved ? "halved" : "" };
      result.damage = total;
    }
    if (!saved) result.effect = s.desc;
    events.push(ev);
  } else if (s.kind === "heal") {
    const r = rollDice(`${s.dice}${castMod(ch) ? fmtMod(castMod(ch)) : ""}`);
    const amount = Math.max(1, r.total);
    events.push({ kind: "roll", reason: label, ...r, total: amount, detail: `healing: ${ability} ${fmtMod(castMod(ch))}` });
    const self = !target || /^(self|me|myself|you|yourself)$/i.test(target) || target.toLowerCase() === ch.name.toLowerCase() || ch.name.toLowerCase().startsWith(target.toLowerCase());
    if (self) changes.push(hpChange(ch, amount));
    Object.assign(result, { healed: amount, target: self ? ch.name : target });
  } else {
    if (s.item) { ch.inventory.push(s.item); changes.push(`Gained: ${s.item}`); }
    if (s.revive) {
      const self = !target || /^(self|me|myself)$/i.test(target) || target.toLowerCase() === ch.name.toLowerCase();
      if (self && ch.hp === 0) changes.push(hpChange(ch, 1));
      else result.effect = `${s.desc} If ${target ?? "the target"} is at 0 hit points, they now have 1.`;
    }
    if (s.ward) { ch.ward = s.ward; changes.push(`Warding Shield: +${s.ward} AC until this encounter ends`); }
    result.effect ??= s.desc;
    events.push({ kind: "change", changes: [`✨ ${label}`] });
  }
  if (changes.length) events.push({ kind: "change", changes });
  if (!s.cantrip) result.slots_left = slotsMax(ch) - ch.slotsUsed;
  return { result, events };
}

function rollTool(ch, input) {
  const notation = str(input.notation, "notation");
  const reason = str(input.reason, "reason");
  const dc = int(input.dc, "dc", { optional: true, min: 1, max: 40 });
  const r = rollDice(notation, adv(input.advantage));
  if (!r) throw new Error(`Invalid dice notation: ${notation}`);
  const outcome = dc === undefined ? undefined : r.total >= dc ? "success" : "failure";
  return { result: { total: r.total, dice: r.dice, dc, outcome }, events: [{ kind: "roll", reason, ...r, dc, outcome, advantage: input.advantage }] };
}

function updateCharacter(ch, input) {
  const u = {
    hp_change: int(input.hp_change, "hp_change", { optional: true, min: -500, max: 500 }),
    gold_change: int(input.gold_change, "gold_change", { optional: true, min: -100000, max: 100000 }),
    level_up: int(input.level_up, "level_up", { optional: true, min: 0, max: 5 }),
    note: str(input.note, "note", { optional: true }),
    add_items: input.add_items === undefined ? undefined : [].concat(input.add_items).map(String),
    remove_items: input.remove_items === undefined ? undefined : [].concat(input.remove_items).map(String),
    end_encounter: input.end_encounter === true,
    rest: input.rest === undefined ? undefined : ["short", "long"].includes(input.rest) ? input.rest : (() => { throw new Error("rest must be short or long."); })(),
  };
  const changes = applyUpdate(ch, u);
  return { result: `Updated. Sheet now:\n${sheetText(ch)}`, events: changes.length ? [{ kind: "change", changes }] : [] };
}

// Adds a fact to the Game Master's hidden notebook. Shows nothing in the story.
function recordSecret(ch, input, ctx) {
  const note = str(input.note, "note");
  if (!ctx?.secrets) throw new Error("The notebook isn't available right now.");
  ctx.secrets.notes.push(note.slice(0, 400));
  return { result: "Recorded in your secret notes.", events: [] };
}

function updateJournal(ch, input) {
  const changes = applyJournal(ch, input);
  return { result: { recorded: changes }, events: [{ kind: "journal", changes }] };
}

const HANDLERS = { update_journal: updateJournal, check, attack, enemy_attack: enemyAttack, use_ability: useAbility, roll_dice: rollTool, update_character: updateCharacter, record_secret: recordSecret };

// ctx: {secrets: {outline, notes: []}, difficulty}: difficulty is "gentle", "standard" or "hard"; secrets is this turn's copy of the Game Master's hidden notes.
export function executeTool(name, input, character, ctx) {
  const fn = HANDLERS[name];
  if (!fn) throw new Error(`Unknown tool ${name}.`);
  if (!input || typeof input !== "object") throw new Error("The tool input must be an object.");
  ensureCharacter(character);
  if (input.luck === true && luckLeft(character) <= 0) {
    throw new Error(`${character.name} has no luck points left (they come back after a long rest). Make the roll without luck.`);
  }
  return fn(character, input, ctx);
}

