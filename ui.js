// Display helpers shared by the API-key version (app.js) and the Claude page (claude-app.js).
import {
  STATS, mod, fmtMod, profBonus, SKILLS, SPELLS, FEATURES, CLASSES, STAT_NAMES,
  attackStats, weaponsCarried, skillBonus, slotsMax, spellDc, spellAttack, sneakDice, ensureCharacter, luckLeft,
} from "./rules.js";
import { companionsHtml } from "./companions.js";
import { stripMechanics } from "./mechanics.js";
import { POINTS_PER_LEVEL, MAX_LEVEL } from "./progress.js";
import { TALENTS, pendingGrowth } from "./levels.js";

const OUTCOME = { success: "Success", failure: "Failure", hit: "Hit", miss: "Miss", saved: "Saved", failed: "Failed" };

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Light Markdown: escapes everything first, then **bold**, *italic* and paragraphs.
export function paragraphs(text) {
  return esc(String(text).trim().replace(/<br\s*\/?>/gi, "\n"))
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1<em>$2</em>")
    .split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("");
}

export function entryHtml(ev) {
  switch (ev.kind) {
    case "player": return `<div class="entry player">${paragraphs(ev.text)}</div>`;
    case "gm": return `<div class="entry gm">${paragraphs(stripMechanics(ev.text))}</div>`;
    case "roll": {
      const adv = ev.advantage && ev.advantage !== "none" ? ` with ${esc(ev.advantage)} (dropped ${ev.dropped})` : "";
      const vs = ev.dc !== undefined && ev.dc !== null
        ? ` vs ${esc(ev.dcLabel ?? "DC")} ${ev.dc}: <strong>${OUTCOME[ev.outcome] ?? esc(ev.outcome)}</strong>` : "";
      const dmg = ev.damage
        ? `<div>Damage: ${esc(ev.damage.notation)} → [${ev.damage.dice.join(", ")}] = <span class="total">${ev.damage.total}</span>${ev.damage.label ? ` <small>(${esc(ev.damage.label)})</small>` : ""}</div>` : "";
      return `<div class="entry roll">🎲 ${esc(ev.reason)}: ${esc(ev.notation)}${adv} → [${ev.dice.join(", ")}]
        = <span class="total">${ev.total}</span>${vs}${ev.detail ? `<div class="why">${esc(ev.detail)}</div>` : ""}${dmg}</div>`;
    }
    case "change": return `<div class="entry change">📜 ${ev.changes.map(esc).join(" · ")}</div>`;
    case "journal": return `<div class="entry change journal">📓 ${ev.changes.map(esc).join(" · ")}</div>`;
    case "notice": return `<div class="entry notice">${esc(ev.text)}</div>`;
    default: return "";
  }
}

export function sheetHtml(ch) {
  ensureCharacter(ch);
  const pct = Math.round((100 * ch.hp) / ch.maxHp);
  const prof = profBonus(ch.level);
  const slots = slotsMax(ch);
  const casting = CLASSES[ch.cls]?.casting;
  const attacks = weaponsCarried(ch).map((w) => {
    const a = attackStats(ch, w);
    return `<li>${esc(w)} <span class="num">${fmtMod(a.toHit)}</span> · ${esc(a.damage)}${a.prof ? "" : " <small>(untrained)</small>"}</li>`;
  }).join("");
  const skills = Object.keys(SKILLS).map((s) => {
    const trained = ch.skills.includes(s);
    return `<li class="${trained ? "trained" : ""}" title="${STAT_NAMES[SKILLS[s]]}${trained ? ", trained" : ""}">${trained ? "●" : "○"} ${esc(s)} <span class="num">${fmtMod(skillBonus(ch, s))}</span></li>`;
  }).join("");
  const spells = ch.spells.map((s) => `<li><details><summary>${esc(s)}${SPELLS[s]?.cantrip ? " <small>(cantrip)</small>" : ""}</summary><div class="desc">${esc(SPELLS[s]?.desc ?? "")}</div></details></li>`).join("");
  const features = ch.features.map((f) => `<li title="${esc(FEATURES[f]?.desc ?? "")}">${esc(f === "Sneak Attack" ? `Sneak Attack (${sneakDice(ch)})` : f)}${ch.featuresUsed?.[f] ? " <small>(used)</small>" : ""}<div class="desc">${esc(FEATURES[f]?.desc ?? "")}</div></li>`).join("");
  return `
    <h3>${esc(ch.name)}</h3>
    <div class="sub">Level ${ch.level} ${esc(ch.cls)}${ch.concept ? ` · ${esc(ch.concept)}` : ""}</div>
    <div class="milestones" title="Milestone points: quests completed and great deeds. ${POINTS_PER_LEVEL} make a level.">${ch.level >= MAX_LEVEL
      ? `<small>Highest level (${MAX_LEVEL})</small>`
      : `<span class="bar"><span style="width:${Math.round(100 * (ch.milestones ?? 0) / POINTS_PER_LEVEL)}%"></span></span> <small>${ch.milestones ?? 0}/${POINTS_PER_LEVEL} to level ${ch.level + 1}</small>`}</div>
    ${pendingGrowth(ch).length ? `<button type="button" class="btn-growth primary" data-level="${pendingGrowth(ch)[0]}">⬆ Level ${pendingGrowth(ch)[0]}: choose how you grow</button>` : ""}
    <div>HP <strong>${ch.hp}</strong> / ${ch.maxHp} · AC <strong>${ch.ac}</strong>${ch.ward ? ` <small>(+${ch.ward} ward)</small>` : ""} · Gold <strong>${ch.gold}</strong></div>
    <div class="hp"><div style="width:${pct}%"></div></div>
    <div class="luck" data-luck="${luckLeft(ch)}" title="Luck points: spend one (🍀 by the Send button) to tilt a roll your way. They come back after a long rest.">${Array.from({ length: ch.luckMax }, (_, i) => `<span class="${i < luckLeft(ch) ? "full" : ""}">🍀</span>`).join("")}
      <small>${luckLeft(ch)}/${ch.luckMax} luck</small></div>
    <div class="stats-grid">${STATS.map((s) =>
      `<div class="stat${ch.saves.includes(s) ? " save" : ""}" title="${STAT_NAMES[s]}${ch.saves.includes(s) ? ": trained saving throw" : ""}"><small>${s}</small><b>${ch.stats[s]}</b><small>${fmtMod(mod(ch.stats[s]))}</small></div>`).join("")}</div>
    <div class="small">Proficiency bonus ${fmtMod(prof)} · Trained saves: ${ch.saves.join(", ")}</div>
    ${companionsHtml(ch, prof)}
    <h4>Attacks <small>(to hit · damage)</small></h4>
    <ul class="plain">${attacks}</ul>
    ${casting ? `<h4>Spells <small>(save DC ${spellDc(ch)} · attack ${fmtMod(spellAttack(ch))})</small></h4>
      <div class="slots" title="Spell slots: they come back after a long rest">${Array.from({ length: slots }, (_, i) => `<span class="${i < slots - ch.slotsUsed ? "full" : ""}"></span>`).join("")}
        <small>${slots - ch.slotsUsed}/${slots} slots</small></div>
      <ul class="plain spells">${spells}</ul>` : ""}
    ${features ? `<h4>Features</h4><ul class="plain spells">${features}</ul>` : ""}
    ${ch.talents?.length ? `<h4>Talents</h4><ul class="plain spells">${ch.talents.map((t) => `<li>${esc(t)}${t === "Field Medic" && ch.featuresUsed?.[t] ? " <small>(used)</small>" : ""}<div class="desc">${esc(TALENTS[t]?.desc ?? "")}</div></li>`).join("")}</ul>` : ""}
    <details><summary>Skills</summary><ul class="plain skills">${skills}</ul></details>
    <h4>Inventory</h4>
    <ul>${ch.inventory.map((i) => `<li>${esc(i)}</li>`).join("") || "<li>Nothing</li>"}</ul>
    ${ch.notes.length ? `<h4>Notes</h4><ul>${ch.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}`;
}

export function statsHtml(scores) {
  return STATS.map((s, i) =>
    `<div class="stat"><small>${s}</small><b>${scores[i]}</b><small>${fmtMod(mod(scores[i]))}</small></div>`).join("");
}

// A short summary of a class for the new-adventure form.
export function classInfoHtml(cls) {
  const c = CLASSES[cls];
  const spells = Object.keys(SPELLS).filter((s) => SPELLS[s].cls === cls);
  return [
    `Trained in ${c.skills.join(", ")}.`,
    spells.length ? `Spells (using ${STAT_NAMES[c.casting]}): ${spells.join(", ")}.` : "",
    c.features?.length ? `Feature: ${c.features.join(", ")}.` : "",
    `Starts with ${c.items.slice(0, 3).join(", ")} and more.`,
  ].filter(Boolean).map(esc).join(" ");
}

// The bar under the latest reply: flip between versions of it, or ask for another.
// i is the version shown (from 0), n how many there are.
export function swipeBarHtml(i, n, rerolled) {
  const arrows = n > 1 ? `
    <button type="button" data-swipe="-1" title="Previous version" aria-label="Previous version"${i <= 0 ? ` disabled data-edge="1"` : ""}>◀</button>
    <span class="count" aria-live="polite">${i + 1} / ${n}</span>
    <button type="button" data-swipe="1" title="Next version" aria-label="Next version"${i >= n - 1 ? ` disabled data-edge="1"` : ""}>▶</button>` : "";
  return `<div class="entry swipes" id="swipes">${arrows}
    <button type="button" data-regen title="Ask the Game Master to write this turn again. Its dice are rolled again too.">↻ Regenerate</button>
    ${rerolled ? `<span class="rerolled" title="This version's dice were rolled again">🎲 dice re-rolled</span>` : ""}</div>`;
}
