// Companions: up to two allies who travel with the hero. The Game Master chooses a type,
// names them and runs them in fights; the numbers come from the type and the hero's level,
// so a companion helps without outshining the hero. They live on the character record, so
// Undo and Regenerate restore them with the rest of the sheet.
//
// ch.companions = [{name, kind, desc, attitude, wounds, talentUsed, surge}]
// Hit points are worked out from the hero's maximum, so companions grow as the hero levels;
// wounds is the damage they've taken.

const clip = (s, n) => String(s ?? "").trim().replace(/\s+/g, " ").slice(0, n);
const key = (s) => clip(s, 60).toLowerCase();
export const MAX_COMPANIONS = 2;

// ac; hp as a share of the hero's maximum; hit added to the hero's proficiency bonus; damage.
export const KINDS = {
  warrior: { label: "Warrior", ac: 15, hp: 0.7, hit: 2, damage: "1d8+2", weapon: "sword or axe", range: "melee",
    talent: "Shield Wall", talentDesc: "Steps in to guard the hero: the next enemy attack on the hero this encounter has disadvantage." },
  archer: { label: "Archer", ac: 13, hp: 0.55, hit: 2, damage: "1d8+1", weapon: "bow", range: "ranged",
    talent: "Covering Shot", talentDesc: "Pins the enemy down: the hero has advantage on their next attack roll." },
  scout: { label: "Scout", ac: 14, hp: 0.55, hit: 2, damage: "1d6+2", weapon: "knives", range: "melee",
    talent: "Scout Ahead", talentDesc: "Goes ahead or keeps watch: the hero has advantage on their next check to spot, track, sneak or find a way." },
  healer: { label: "Healer", ac: 12, hp: 0.5, hit: 1, damage: "1d6", weapon: "staff", range: "melee",
    talent: "Tend Wounds", talentDesc: "Heals the hero, or another companion, 1d8 + the hero's level." },
  mage: { label: "Mage", ac: 11, hp: 0.45, hit: 2, damage: "1d10", weapon: "spell", range: "ranged",
    talent: "Arcane Surge", talentDesc: "Gathers power: their next attack deals 2d8 extra damage." },
  beast: { label: "Beast", ac: 13, hp: 0.5, hit: 2, damage: "1d6+2", weapon: "bite and claws", range: "melee",
    talent: "Knock Down", talentDesc: "Drags the enemy down: the next attack against it has advantage." },
};

export function ensureCompanions(ch) {
  ch.companions ??= [];
  return ch.companions;
}

export const findCompanion = (ch, name) => ensureCompanions(ch).find((c) => key(c.name) === key(name));

/** A companion's numbers. prof: the hero's proficiency bonus. */
export function companionStats(c, ch, prof) {
  const k = KINDS[c.kind] ?? KINDS.warrior;
  const maxHp = Math.max(4, Math.round(ch.maxHp * k.hp));
  return { ...k, maxHp, hp: Math.max(0, maxHp - (c.wounds ?? 0)), toHit: prof + k.hit };
}

export function addCompanion(ch, spec) {
  ensureCompanions(ch);
  const name = clip(spec?.name, 40);
  if (!name) throw new Error("add_companion needs a name.");
  if (!KINDS[spec.kind]) throw new Error(`A companion's kind is one of: ${Object.keys(KINDS).join(", ")}.`);
  if (findCompanion(ch, name)) throw new Error(`${name} is already a companion.`);
  if (ch.companions.length >= MAX_COMPANIONS) {
    throw new Error(`${ch.name} already has ${MAX_COMPANIONS} companions (${ch.companions.map((c) => c.name).join(", ")}). One must leave before another joins.`);
  }
  ch.companions.push({ name, kind: spec.kind, desc: clip(spec.description, 160), attitude: clip(spec.attitude, 30) || "loyal", wounds: 0, talentUsed: false, surge: false });
  const kind = KINDS[spec.kind].label.toLowerCase();
  return `${name}, ${/^[aeiou]/.test(kind) ? "an" : "a"} ${kind}, joins you`;
}

/** Wounds a companion; returns the damage actually taken. */
export function woundCompanion(c, ch, prof, amount) {
  const s = companionStats(c, ch, prof);
  const taken = Math.min(s.hp, Math.max(0, amount));
  c.wounds = (c.wounds ?? 0) + taken;
  return taken;
}

export function healCompanion(c, ch, prof, amount) {
  const before = companionStats(c, ch, prof).hp;
  c.wounds = Math.max(0, (c.wounds ?? 0) - Math.max(0, amount));
  return `${c.name} HP ${before} → ${companionStats(c, ch, prof).hp}`;
}

/** Rests: a short rest heals half their wounds, a long rest all; talents come back either way. */
export function restCompanions(ch, kind) {
  for (const c of ensureCompanions(ch)) {
    c.wounds = kind === "long" ? 0 : Math.floor((c.wounds ?? 0) / 2);
    c.talentUsed = false;
  }
}

/** The companions for the Game Master. */
export function companionsText(ch, prof) {
  const cs = ensureCompanions(ch);
  if (!cs.length) return "Companions: none. (Anyone who has joined the hero must be added with add_companion.)";
  return "Companions (you run them):\n" + cs.map((c) => {
    const s = companionStats(c, ch, prof);
    return `- ${c.name}, ${s.label.toLowerCase()}${c.desc ? ` (${c.desc})` : ""}, ${c.attitude}: HP ${s.hp}/${s.maxHp}${s.hp ? "" : " (down)"}, AC ${s.ac}, ${s.weapon} +${s.toHit} to hit, ${s.damage} damage (${s.range}). `
      + `Talent, once per rest: ${s.talent}: ${s.talentDesc}${c.talentUsed ? " (used)" : ""}${c.surge ? " Arcane Surge is ready on their next attack." : ""}`;
  }).join("\n");
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);

/** The companions on the character sheet: a small stat block each. */
export function companionsHtml(ch, prof) {
  const cs = ensureCompanions(ch);
  if (!cs.length) return "";
  return `<h4 class="companions-head">Companions</h4>` + cs.map((c) => {
    const s = companionStats(c, ch, prof);
    const pct = Math.round((100 * s.hp) / s.maxHp);
    return `<div class="companion${s.hp ? "" : " down"}">
      <div><b>${esc(c.name)}</b> <small>${esc(s.label)}${c.attitude ? ` · ${esc(c.attitude)}` : ""}${s.hp ? "" : " · down"}</small></div>
      ${c.desc ? `<div class="desc">${esc(c.desc)}</div>` : ""}
      <div class="line">HP <strong>${s.hp}</strong> / ${s.maxHp} · AC <strong>${s.ac}</strong> · ${esc(s.weapon)} <span class="num">+${s.toHit}</span> · ${esc(s.damage)}</div>
      <div class="hp"><div style="width:${pct}%"></div></div>
      <details><summary>${esc(s.talent)}${c.talentUsed ? " <small>(used)</small>" : ""}</summary><div class="desc">${esc(s.talentDesc)} Once per rest.</div></details>
    </div>`;
  }).join("");
}
