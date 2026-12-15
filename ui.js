// Display helpers shared by the API-key version (app.js) and the Claude page (claude-app.js).
import { STATS, mod, fmtMod } from "./rules.js";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Light Markdown: escapes everything first, then **bold**, *italic* and paragraphs.
export function paragraphs(text) {
  return esc(String(text).trim())
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1<em>$2</em>")
    .split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("");
}

export function entryHtml(ev) {
  switch (ev.kind) {
    case "player": return `<div class="entry player">${paragraphs(ev.text)}</div>`;
    case "gm": return `<div class="entry gm">${paragraphs(ev.text)}</div>`;
    case "roll": {
      const adv = ev.advantage && ev.advantage !== "none" ? ` with ${esc(ev.advantage)} (dropped ${ev.dropped})` : "";
      const vs = ev.dc !== undefined && ev.dc !== null ? ` vs ${ev.dc}: <strong>${ev.outcome === "success" ? "Success" : "Failure"}</strong>` : "";
      return `<div class="entry roll">🎲 ${esc(ev.reason)}: ${esc(ev.notation)}${adv} → [${ev.dice.join(", ")}]
        = <span class="total">${ev.total}</span>${vs}</div>`;
    }
    case "change": return `<div class="entry change">📜 ${ev.changes.map(esc).join(" · ")}</div>`;
    case "notice": return `<div class="entry notice">${esc(ev.text)}</div>`;
    default: return "";
  }
}

export function sheetHtml(ch) {
  const pct = Math.round((100 * ch.hp) / ch.maxHp);
  return `
    <h3>${esc(ch.name)}</h3>
    <div class="sub">Level ${ch.level} ${esc(ch.cls)}${ch.concept ? ` · ${esc(ch.concept)}` : ""}</div>
    <div>HP <strong>${ch.hp}</strong> / ${ch.maxHp} · AC <strong>${ch.ac}</strong> · Gold <strong>${ch.gold}</strong></div>
    <div class="hp"><div style="width:${pct}%"></div></div>
    <div class="stats-grid">${STATS.map((s) =>
      `<div class="stat"><small>${s}</small><b>${ch.stats[s]}</b><small>${fmtMod(mod(ch.stats[s]))}</small></div>`).join("")}</div>
    <h4>Inventory</h4>
    <ul>${ch.inventory.map((i) => `<li>${esc(i)}</li>`).join("") || "<li>Nothing</li>"}</ul>
    ${ch.notes.length ? `<h4>Notes</h4><ul>${ch.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}`;
}

export function statsHtml(scores) {
  return STATS.map((s, i) =>
    `<div class="stat"><small>${s}</small><b>${scores[i]}</b><small>${fmtMod(mod(scores[i]))}</small></div>`).join("");
}
