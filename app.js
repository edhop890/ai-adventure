import { CLASSES, STATS, mod, fmtMod, rollAbilityScores, makeCharacter } from "./rules.js";
import { MODELS, DEFAULT_MODEL, playTurn } from "./gm.js";
import { listCampaigns, getCampaign, saveCampaign, deleteCampaign, loadSettings, saveSettings } from "./storage.js";

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let settings = { model: DEFAULT_MODEL, effort: "medium", apiKey: "", ...loadSettings() };
let campaign = null;      // the campaign being played
let busy = false;
let abort = null;
let newScores = rollAbilityScores();

const OPENING = "Begin the adventure: introduce my character's situation and set the opening scene.";

// ---------- views ----------
function show(view) {
  for (const v of document.querySelectorAll(".view")) v.hidden = v.id !== `view-${view}`;
  $("#campaign-title").textContent = view === "play" && campaign ? campaign.title : "";
  updateCost();
}

function updateCost() {
  $("#cost").textContent = campaign && !$("#view-play").hidden ? `≈ $${(campaign.cost ?? 0).toFixed(2)}` : "";
}

// ---------- home ----------
async function renderHome() {
  campaign = null;
  const list = (await listCampaigns()).sort((a, b) => b.updated - a.updated);
  $("#no-campaigns").hidden = list.length > 0;
  $("#key-warning").hidden = !!settings.apiKey;
  $("#campaign-list").innerHTML = list.map((c) => `
    <li>
      <div class="grow">
        <div>${esc(c.title)}</div>
        <div class="meta">${esc(c.character.name)}, level ${c.character.level} ${esc(c.character.cls)} ·
          ${c.log.length} entries · last played ${new Date(c.updated).toLocaleDateString()}</div>
      </div>
      <button data-play="${esc(c.id)}" class="primary">Play</button>
      <button data-export="${esc(c.id)}" title="Download a save file (for backup or another device)">Save file</button>
      <button data-delete="${esc(c.id)}" class="danger">Delete</button>
    </li>`).join("");
  show("home");
}

$("#campaign-list").addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.play) openCampaign(await getCampaign(b.dataset.play));
  if (b.dataset.export) exportCampaign(await getCampaign(b.dataset.export));
  if (b.dataset.delete) {
    const c = await getCampaign(b.dataset.delete);
    if (confirm(`Delete "${c.title}" for good? Download a save file first if you might want it back.`)) {
      await deleteCampaign(c.id); renderHome();
    }
  }
});

function exportCampaign(c) {
  const blob = new Blob([JSON.stringify(c)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${c.title.replace(/[^\w\- ]+/g, "").trim() || "adventure"}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

$("#import-file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    const c = JSON.parse(await file.text());
    if (!c || !Array.isArray(c.messages) || !Array.isArray(c.log) || !c.character || !c.setup) throw new Error("not a save file");
    if (await getCampaign(c.id)) {
      if (!confirm(`You already have "${c.title}" here. Replace it with the version from this file?`)) {
        c.id = crypto.randomUUID(); c.title += " (imported)";
      }
    }
    await saveCampaign(c);
    renderHome();
  } catch (err) {
    alert(`That file couldn't be imported (${err.message}).`);
  }
});

// ---------- new campaign ----------
$("#cls-select").innerHTML = Object.keys(CLASSES).map((c) => `<option>${c}</option>`).join("");

function renderNewStats() {
  $("#stats-grid").innerHTML = STATS.map((s, i) =>
    `<div class="stat"><small>${s}</small><b>${newScores[i]}</b><small>${fmtMod(mod(newScores[i]))}</small></div>`).join("");
}
$("#btn-reroll").addEventListener("click", () => { newScores = rollAbilityScores(); renderNewStats(); });
$("#btn-new").addEventListener("click", () => { $("#new-form").reset(); newScores = rollAbilityScores(); renderNewStats(); show("new"); });
$("#btn-cancel-new").addEventListener("click", renderHome);

$("#new-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const world = f.get("world") === "custom" ? (f.get("extra") || "A setting of the player's choosing") : f.get("world");
  const name = f.get("name").trim();
  const c = {
    id: crypto.randomUUID(),
    title: `${name}'s adventure`,
    created: Date.now(),
    setup: { style: f.get("style"), world, extra: f.get("world") === "custom" ? "" : f.get("extra").trim() },
    character: makeCharacter({ name, cls: f.get("cls"), concept: f.get("concept").trim(), scores: newScores }),
    messages: [], log: [], checkpoints: [], cost: 0,
  };
  await saveCampaign(c);
  openCampaign(c);
  takeTurn(OPENING, { hidden: true });
});

// ---------- playing ----------
function openCampaign(c) {
  campaign = c;
  renderLog();
  renderSheet(c.character);
  show("play");
  setBusy(false);
  $("#action").focus();
}

function paragraphs(text) {
  return esc(text.trim())
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1<em>$2</em>")
    .split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("");
}

function entryHtml(ev) {
  switch (ev.kind) {
    case "player": return `<div class="entry player">${paragraphs(ev.text)}</div>`;
    case "gm": return `<div class="entry gm">${paragraphs(ev.text)}</div>`;
    case "roll": {
      const adv = ev.advantage && ev.advantage !== "none" ? ` with ${ev.advantage} (dropped ${ev.dropped})` : "";
      const vs = ev.dc !== undefined ? ` vs ${ev.dc}: <strong>${ev.outcome === "success" ? "Success" : "Failure"}</strong>` : "";
      return `<div class="entry roll">🎲 ${esc(ev.reason)}: ${esc(ev.notation)}${adv} → [${ev.dice.join(", ")}]
        = <span class="total">${ev.total}</span>${vs}</div>`;
    }
    case "change": return `<div class="entry change">📜 ${ev.changes.map(esc).join(" · ")}</div>`;
    case "notice": return `<div class="entry notice">${esc(ev.text)}</div>`;
    default: return "";
  }
}

function renderLog() {
  $("#log").innerHTML = campaign.log.map(entryHtml).join("");
  scrollDown();
}

function scrollDown() {
  const log = $("#log");
  log.scrollTop = log.scrollHeight;
  if (window.innerWidth <= 800) window.scrollTo(0, document.body.scrollHeight);
}

function appendEntry(html) {
  $("#log").insertAdjacentHTML("beforeend", html);
  scrollDown();
  return $("#log").lastElementChild;
}

function renderSheet(ch) {
  const pct = Math.round((100 * ch.hp) / ch.maxHp);
  $("#sheet").innerHTML = `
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

function setBusy(on) {
  busy = on;
  $("#btn-send").disabled = on;
  $("#btn-undo").disabled = on || !campaign?.checkpoints?.length;
  $("#btn-stop").hidden = !on;
}

async function takeTurn(text, { hidden = false } = {}) {
  if (busy) return;
  if (!settings.apiKey) { openSettings(); return; }
  setBusy(true);
  const playerEv = hidden ? null : { kind: "player", text };
  if (playerEv) appendEntry(entryHtml(playerEv));
  let thinkingEl = null;
  const els = new Map();
  abort = new AbortController();

  const ui = {
    thinking(on) {
      if (on && !thinkingEl) thinkingEl = appendEntry(`<div class="entry thinking">The Game Master is thinking</div>`);
      if (!on && thinkingEl) { thinkingEl.remove(); thinkingEl = null; }
    },
    gmText(ev) {
      if (!els.has(ev)) els.set(ev, appendEntry(`<div class="entry gm"></div>`));
      els.get(ev).innerHTML = paragraphs(ev.text);
      scrollDown();
    },
    event(ev) { appendEntry(entryHtml(ev)); },
    sheet(ch) { renderSheet(ch); },
  };

  try {
    const r = await playTurn({ campaign, settings, playerText: text, signal: abort.signal, ui });
    campaign.checkpoints = [...(campaign.checkpoints ?? []), {
      messages: campaign.messages.length, log: campaign.log.length,
      character: campaign.character, cost: campaign.cost, text: hidden ? "" : text,
    }].slice(-50);
    campaign.messages = r.messages;
    campaign.character = r.character;
    campaign.log = [...campaign.log, ...(playerEv ? [playerEv] : []), ...r.events];
    campaign.cost = (campaign.cost ?? 0) + r.cost;
    await saveCampaign(campaign);
    renderLog();
    renderSheet(campaign.character);
  } catch (err) {
    // Nothing was saved: put the story back as it was and give the player their text back.
    renderLog();
    renderSheet(campaign.character);
    if (!hidden) $("#action").value = text;
    if (err.kind !== "aborted") {
      appendEntry(entryHtml({ kind: "notice", text: err.message }));
      if (hidden) appendEntry(`<div class="entry"><button id="btn-retry-open" class="primary">Try starting the adventure again</button></div>`)
        .querySelector("button").addEventListener("click", () => takeTurn(OPENING, { hidden: true }));
    }
    if (err.kind === "auth") openSettings();
    console.error(err);
  } finally {
    abort = null;
    setBusy(false);
    updateCost();
  }
}

$("#action-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = $("#action").value.trim();
  if (!text || busy) return;
  $("#action").value = "";
  takeTurn(text);
});
$("#action").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("#action-form").requestSubmit(); }
});
$("#btn-stop").addEventListener("click", () => abort?.abort());

$("#btn-undo").addEventListener("click", async () => {
  const cp = campaign.checkpoints?.at(-1);
  if (!cp || busy) return;
  campaign.checkpoints = campaign.checkpoints.slice(0, -1);
  campaign.messages = campaign.messages.slice(0, cp.messages);
  campaign.log = campaign.log.slice(0, cp.log);
  campaign.character = cp.character;
  campaign.cost = cp.cost;   // the money was spent, but this keeps the counter tied to the story
  await saveCampaign(campaign);
  renderLog();
  renderSheet(campaign.character);
  setBusy(false);
  updateCost();
  if (cp.text) $("#action").value = cp.text;
  else takeTurn(OPENING, { hidden: true }); // undoing the opening scene re-rolls it
});

$("#btn-home").addEventListener("click", () => { if (!busy) renderHome(); });

// ---------- settings ----------
$("#set-model").innerHTML = Object.entries(MODELS).map(([id, m]) => `<option value="${id}">${esc(m.label)}</option>`).join("");

function openSettings() {
  $("#set-key").value = settings.apiKey ?? "";
  $("#set-model").value = settings.model in MODELS ? settings.model : DEFAULT_MODEL;
  $("#set-effort").value = settings.effort ?? "medium";
  $("#btn-export").disabled = !campaign;
  $("#settings").returnValue = "";
  $("#settings").showModal();
}
$("#btn-settings").addEventListener("click", openSettings);
$("#btn-export").addEventListener("click", () => campaign && exportCampaign(campaign));
$("#settings").addEventListener("close", () => {
  if ($("#settings").returnValue !== "save") return;
  settings = { apiKey: $("#set-key").value.trim(), model: $("#set-model").value, effort: $("#set-effort").value };
  saveSettings(settings);
  $("#key-warning").hidden = !!settings.apiKey;
});

renderNewStats();
renderHome();
