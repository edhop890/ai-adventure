import { CLASSES, rollAbilityScores, makeCharacter, ensureCharacter, difficultyOf } from "./rules.js";
import { classInfoHtml, esc, paragraphs, entryHtml, sheetHtml, statsHtml, swipeBarHtml } from "./ui.js";
import { MODELS, DEFAULT_MODEL, playTurn, writeOutline, writeText, isReady } from "./gm.js";
import { journalHtml, chaptersHtml } from "./journal.js";
import { mapHtml } from "./places.js";
import { pendingGrowth, applyGrowth } from "./levels.js";
import { askGrowth } from "./levelup.js";
import { chapterPrompt, mergePrompt, parseChapter, mergeCount, chaptersEnd } from "./chapters.js";
import { fetchModels, priceLabel } from "./openrouter.js";
import { namesOptionsHtml, styleFromOutline } from "./names.js";
import { scrollToEnd, showStart, showLatestTurn, keepPlace, nudge } from "./scroll.js";
import { listCampaigns, getCampaign, saveCampaign, deleteCampaign, loadSettings, saveSettings, library } from "./storage.js";
import { isChat, CHAT_OPENING, chatSheetHtml, makePersona, ensurePersona, firstMessage } from "./chat.js";
import { setupChatForm } from "./chat-ui.js";
import { stripMechanics, claimedJournal, missedJournalNote } from "./mechanics.js";

const $ = (sel) => document.querySelector(sel);

let settings = { provider: "anthropic", model: DEFAULT_MODEL, effort: "medium", apiKey: "", orKey: "", orModel: "", ...loadSettings() };
let campaign = null;      // the campaign being played
let busy = false;
let abort = null;
let newScores = rollAbilityScores();

const OPENING = "Begin the adventure: introduce my character's situation and set the opening scene.";

// Adventure or character chat (chat.js): what differs between them.
const chatting = () => isChat(campaign?.setup);
const openingText = () => (chatting() ? CHAT_OPENING : OPENING);
const narrator = () => (chatting() ? campaign.setup.ai.name : "The Game Master");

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
  $("#key-warning").hidden = isReady(settings);
  $("#campaign-list").innerHTML = list.map((c) => `
    <li>
      <div class="grow">
        <div>${esc(c.title)}</div>
        <div class="meta">${isChat(c.setup) ? `A conversation with ${esc(c.setup.ai?.name)}, as ${esc(c.character.name)}` : `${esc(c.character.name)}, level ${c.character.level} ${esc(c.character.cls)}`} ·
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
const showClassInfo = () => { $("#class-info").innerHTML = classInfoHtml($("#cls-select").value); };
$("#cls-select").addEventListener("change", showClassInfo);

function renderNewStats() {
  $("#stats-grid").innerHTML = statsHtml(newScores);
}
$("#btn-reroll").addEventListener("click", () => { newScores = rollAbilityScores(); renderNewStats(); });
$("#btn-new").addEventListener("click", () => { $("#new-form").reset(); $("#new-error").hidden = true; newScores = rollAbilityScores(); renderNewStats(); showClassInfo(); showMode(); show("new"); });

// Adventure or character chat: only the chosen side of the form is shown, checked and sent.
const chatForm = setupChatForm({ getStore: () => library, ask: async (q) => confirm(q) });
function showMode() {
  const chat = $("#new-form input[name=mode]:checked")?.value === "chat";
  $("#chat-fields").hidden = !chat;
  $("#adventure-fields").hidden = chat;
  for (const f of $("#chat-fields").querySelectorAll("fieldset")) f.disabled = !chat;
  for (const f of $("#adventure-fields").querySelectorAll("fieldset")) f.disabled = chat;
  $("#btn-begin-new").textContent = chat ? "Begin the conversation" : "Begin the adventure";
  $("#new-form h1").textContent = chat ? "New conversation" : "New adventure";
  if (chat) chatForm.refresh().catch((e) => console.error(e));
}
for (const r of document.querySelectorAll("#new-form input[name=mode]")) r.addEventListener("change", showMode);
$("#btn-cancel-new").addEventListener("click", renderHome);

$("#new-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if ($("#new-form input[name=mode]:checked")?.value === "chat") return newChat();
  const f = new FormData(e.target);
  const world = f.get("world") === "custom" ? (f.get("extra") || "A setting of the player's choosing") : f.get("world");
  const name = f.get("name").trim();
  const c = {
    id: crypto.randomUUID(),
    title: `${name}'s adventure`,
    created: Date.now(),
    setup: { style: f.get("style"), world, extra: f.get("world") === "custom" ? "" : f.get("extra").trim(), names: f.get("names") || "auto",
      difficulty: f.get("difficulty") || "standard", startLevel: Number(f.get("startLevel")) || 1 },
    character: makeCharacter({ name, cls: f.get("cls"), concept: f.get("concept").trim(), scores: newScores, level: Number(f.get("startLevel")) || 1, difficulty: f.get("difficulty") || "standard" }),
    messages: [], log: [], checkpoints: [], cost: 0,
    secrets: { outline: "", notes: [] },
  };
  await saveCampaign(c);
  openCampaign(c);
  beginAdventure();
});

// A new character chat: the character's card is copied into the chat, so later edits in the
// library don't change a conversation already begun.
async function newChat() {
  let choice;
  try { choice = chatForm.read(); } catch (err) { $("#new-error").textContent = err.message; $("#new-error").hidden = false; return; }
  $("#new-error").hidden = true;
  const { ai, persona, savePersona, extra } = choice;
  if (savePersona) await library.saveLib("personas", { ...persona, updated: Date.now() }).catch(() => {});
  const c = {
    id: crypto.randomUUID(),
    title: `${persona.name} and ${ai.name}`,
    created: Date.now(),
    setup: { mode: "chat", ai, persona: { name: persona.name, appearance: persona.appearance, background: persona.background }, extra, world: `A conversation with ${ai.name}`, names: "auto" },
    character: makePersona(persona),
    messages: [], log: [], checkpoints: [], cost: 0,
    secrets: { outline: "", notes: [] },
  };
  await saveCampaign(c);
  openCampaign(c);
  beginAdventure();
}

// ---------- playing ----------
function openCampaign(c) {
  campaign = c;
  const chat = isChat(c.setup);
  document.body.classList.toggle("chat-mode", chat);
  if (chat && $("#map-tab")) { $("#map-tab").hidden = true; document.querySelector(".tabs [data-tab=sheet]")?.click(); }
  $("#action").placeholder = chat ? "What do you say or do? (Enter to send, Shift+Enter for a new line)" : "What do you do? (Enter to send, Shift+Enter for a new line)";
  if (chat) ensurePersona(c.character); else ensureCharacter(c.character);
  c.secrets ??= { outline: "", notes: [] };
  c.secrets.notes ??= [];
  $("#player-notes").value = c.playerNotes ?? "";
  renderLog();
  if (!c.log.length) {
    appendEntry(`<div class="entry"><button class="primary" id="btn-begin">${chat ? "Begin the conversation" : "Begin the adventure"}</button></div>`)
      .querySelector("button").addEventListener("click", beginAdventure);
  }
  if (c.log.length && !c.secrets.outline && !chat) {
    appendEntry(entryHtml({ kind: "notice",
      text: "Tip: this adventure began before secret outlines existed. To help the Game Master keep its mysteries straight, open Settings and choose “Prepare one from the story so far”." }));
  }
  renderSheet(c.character);
  show("play");
  setBusy(false);
  showLatestTurn(); // pick up reading at the start of the last reply
  $("#action").focus({ preventScroll: true });
}

function renderLog() {
  $("#log").innerHTML = campaign.log.map(entryHtml).join("") + swipeBar();
  scrollDown();
}

// ---------- versions of the latest turn ----------
// campaign.swipes = {cp, versions: [{messages, log, character, notes, rerolled}], current}
// holds every version of the latest turn: what it added to the story and what the sheet and
// secret notes were after it. cp is the number of checkpoints when it was made, so it is only
// used while that turn is still the latest. A new turn or Undo fixes the choice and drops it.
const MAX_VERSIONS = 10;
const lastCheckpoint = () => campaign?.checkpoints?.at(-1);

function swipes() {
  const s = campaign.swipes;
  return s && s.cp === campaign.checkpoints?.length ? s : null;
}

function swipeBar() {
  const cp = lastCheckpoint();
  if (!cp || campaign.log.length <= cp.log) return ""; // no turn yet, or it's being rewritten
  const s = swipes();
  return s ? swipeBarHtml(s.current, s.versions.length, s.versions[s.current].rerolled) : swipeBarHtml(0, 1, false);
}

// This turn as it stands now, as a version.
// rerolled: a regenerated version whose dice were rolled again (shown as a note on it).
function currentVersion(cp, regenerated) {
  const log = campaign.log.slice(cp.log);
  return {
    messages: campaign.messages.slice(cp.messages), log,
    character: campaign.character, notes: campaign.secrets.notes,
    rerolled: regenerated && log.some((e) => e.kind === "roll"),
  };
}

// Puts the story, sheet and notes back to how they were before the latest turn.
function rollBack(cp) {
  campaign.messages = campaign.messages.slice(0, cp.messages);
  campaign.log = campaign.log.slice(0, cp.log);
  campaign.character = cp.character;
  if (cp.secrets) campaign.secrets = { outline: campaign.secrets.outline, notes: campaign.secrets.notes.slice(0, cp.secrets.notes.length) };
}

function applyVersion(i) {
  const cp = lastCheckpoint(), s = swipes(), v = s.versions[i];
  rollBack(cp);
  campaign.messages = [...campaign.messages, ...v.messages];
  campaign.log = [...campaign.log, ...v.log];
  campaign.character = v.character;
  campaign.secrets = { outline: campaign.secrets.outline, notes: v.notes };
  s.current = i;
}

async function regenerate() {
  const cp = lastCheckpoint();
  if (!cp || busy || !isReady(settings)) { if (!isReady(settings)) openSettings(); return; }
  campaign.swipes = swipes() ?? { cp: campaign.checkpoints.length, versions: [currentVersion(cp, false)], current: 0 };
  rollBack(cp);
  renderLog();
  renderSheet(campaign.character);
  await takeTurn(cp.text || openingText(), { hidden: !cp.text, regenerating: true });
}

$("#log").addEventListener("click", async (e) => {
  const b = e.target.closest("#swipes button");
  if (!b || busy) return;
  if ("regen" in b.dataset) return regenerate();
  const s = swipes();
  const i = s.current + Number(b.dataset.swipe);
  if (i < 0 || i >= s.versions.length) return;
  applyVersion(i);
  await saveCampaign(campaign);
  renderLog();
  renderSheet(campaign.character);
  showLatestTurn();
});

// While a turn is waiting for the Game Master, the story follows the newest entry. When the
// reply begins, its start is shown at the top and the page stops moving, so the player reads
// from the top at their own pace.
let follow = true;
function scrollDown() { if (follow) scrollToEnd(); else nudge(); }
function replyStarted(el) {
  if (!follow) return;
  follow = false;
  showStart(el);
}

function appendEntry(html) {
  $("#log").insertAdjacentHTML("beforeend", html);
  scrollDown();
  return $("#log").lastElementChild;
}

function renderSheet(ch) {
  if (chatting()) {
    ensurePersona(ch);
    $("#sheet").innerHTML = chatSheetHtml(campaign.setup);
    $("#journal").innerHTML = journalHtml(ch);
    $("#chapters").innerHTML = chaptersHtml(campaign?.chapters);
    return;
  }
  ensureCharacter(ch, campaign?.setup); // luck points follow the adventure's difficulty
  $("#sheet").innerHTML = sheetHtml(ch);
  $("#journal").innerHTML = journalHtml(ch);
  $("#map").innerHTML = mapHtml(ch);
  $("#chapters").innerHTML = chaptersHtml(campaign?.chapters);
}

// The player's own notes, in the journal tab: saved as they type, and read by the Game Master.
let notesTimer = null;
$("#player-notes").addEventListener("input", () => {
  if (!campaign) return;
  campaign.playerNotes = $("#player-notes").value;
  clearTimeout(notesTimer);
  const c = campaign;
  notesTimer = setTimeout(() => saveCampaign(c), 600);
});

// ---------- chapters of the story so far (chapters.js) ----------
// When the story sent in full grows past CHAPTER_TRIGGER characters, its oldest part (about
// CHAPTER_SIZE, never the last KEEP_TURNS turns) is written up as a chapter, and from then on
// the chapter is sent instead. The full story stays saved; Undo only ever touches the last turn.
const CHAPTER_TRIGGER = 160_000, CHAPTER_SIZE = 60_000, KEEP_TURNS = 8;
const size = (msgs) => JSON.stringify(msgs).length;
// Where each turn begins: a player message (the others in between are tool results).
const turnStarts = (msgs) => msgs.flatMap((m, i) => m.role === "user" && (typeof m.content === "string" || m.content.some((b) => b.type === "text")) ? [i] : []);
function readable(m) {
  const blocks = typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content;
  const text = blocks.filter((b) => b.type === "text" && !/^<(character_sheet|fresh_names|persona)>/.test(b.text)).map((b) => b.text).join("\n").trim();
  if (!text) return "";
  if (m.role === "assistant") return `${chatting() ? campaign.setup.ai.name.toUpperCase() : "GAME MASTER"}: ${text}`;
  return text === OPENING || text === CHAT_OPENING ? "(The story begins.)" : `PLAYER: ${text}`;
}

async function writeChapters(signal) {
  for (let round = 0; round < 3; round++) {
    const msgs = campaign.messages, start = chaptersEnd(campaign);
    if (size(msgs.slice(start)) < CHAPTER_TRIGGER) return;
    const starts = turnStarts(msgs).filter((i) => i > start);
    const limit = starts.at(-KEEP_TURNS);
    // Wait until there's a whole chapter's worth of older turns, so chapters aren't written every turn.
    if (limit === undefined || size(msgs.slice(start, limit)) < CHAPTER_SIZE) return;
    const end = starts.find((s) => s <= limit && size(msgs.slice(start, s)) >= CHAPTER_SIZE) ?? limit;
    const note = appendEntry(`<div class="entry thinking">The Game Master is writing up the earlier story as a chapter</div>`);
    try {
      const story = msgs.slice(start, end).map(readable).filter(Boolean).join("\n\n");
      const chapters = campaign.chapters ?? [];
      const r = await writeText({ settings, prompt: chapterPrompt(campaign.setup, campaign.character, story, chapters), signal });
      let next = [...chapters, { ...parseChapter(r.text), through: end }];
      campaign.cost = (campaign.cost ?? 0) + r.cost;
      const n = mergeCount(next);
      if (n) {
        const m = await writeText({ settings, prompt: mergePrompt(campaign.setup, campaign.character, next.slice(0, n)), signal });
        next = [{ ...parseChapter(m.text), through: next[n - 1].through }, ...next.slice(n)];
        campaign.cost += m.cost;
      }
      campaign.chapters = next;
      await saveCampaign(campaign);
      $("#chapters").innerHTML = chaptersHtml(campaign.chapters);
    } finally {
      note.remove();
    }
  }
}

function setBusy(on) {
  busy = on;
  for (const b of document.querySelectorAll("#swipes button")) b.disabled = on || b.dataset.edge === "1";
  $("#btn-send").disabled = on;
  $("#btn-undo").disabled = on || !campaign?.checkpoints?.length;
  $("#btn-stop").hidden = !on;
}

// A new adventure: the Game Master prepares the secret outline, then sets the opening scene.
async function beginAdventure() {
  if (chatting()) return beginChat();
  if (!isReady(settings)) return openSettings();
  $("#btn-begin")?.closest(".entry").remove();
  if (!campaign.secrets.outline) await prepareOutline();
  takeTurn(OPENING, { hidden: true });
}

// A chat begins with the character's first message as written (no AI call, so no key needed yet),
// or, without one, an opening the AI writes. The written one is kept as the reply to a hidden
// opening request, so the story sent to the AI starts with the player, as it must.
async function beginChat() {
  const first = firstMessage(campaign.setup);
  if (!first) {
    if (!isReady(settings)) return openSettings();
    $("#btn-begin")?.closest(".entry").remove();
    return takeTurn(CHAT_OPENING, { hidden: true });
  }
  $("#btn-begin")?.closest(".entry").remove();
  campaign.messages = [{ role: "user", content: [{ type: "text", text: CHAT_OPENING }] }, { role: "assistant", content: [{ type: "text", text: first }] }];
  campaign.log = [{ kind: "gm", text: first }];
  await saveCampaign(campaign);
  renderLog();
  setBusy(false);
  showStart($("#log .entry.gm"));
  $("#action").focus({ preventScroll: true });
}

// The story so far as plain text, newest part kept if it's too long.
function storyText() {
  const parts = [];
  let used = 0;
  for (let i = campaign.log.length - 1; i >= 0; i--) {
    const e = campaign.log[i];
    if (e.kind !== "player" && e.kind !== "gm") continue;
    const part = `${e.kind === "player" ? "PLAYER" : "GAME MASTER"}: ${e.text}`;
    if (used + part.length > 150_000) { parts.unshift("(The earliest part of the story is left out.)"); break; }
    used += part.length;
    parts.unshift(part);
  }
  const chapters = (campaign.chapters ?? []).map((c, i) => `CHAPTER ${i + 1}: ${c.title}\n${c.text}`);
  return [...chapters, ...parts].join("\n\n");
}

// Asks the Game Master to write the hidden outline: for a new adventure, or to fit the story so far.
async function prepareOutline() {
  if (!campaign || busy) return false;
  if (!isReady(settings)) { openSettings(); return false; }
  setBusy(true);
  const c = campaign;
  const midway = c.log.some((e) => e.kind === "gm");
  const note = appendEntry(`<div class="entry thinking">${midway ? "The Game Master is studying the story and preparing a secret outline" : "The Game Master is preparing your adventure"}</div>`);
  abort = new AbortController();
  try {
    const r = await writeOutline({ campaign: c, settings, storySoFar: midway ? storyText() : "", signal: abort.signal });
    c.secrets = { outline: r.outline, notes: midway ? [] : c.secrets.notes };
    if ((c.setup.names ?? "auto") === "auto" && !c.setup.namesChosen) c.setup.namesChosen = styleFromOutline(r.outline) ?? undefined;
    c.cost = (c.cost ?? 0) + r.cost;
    await saveCampaign(c);
    note.remove();
    if (midway) appendEntry(entryHtml({ kind: "change", changes: ["🔒 The Game Master has prepared a secret outline."] }));
    return true;
  } catch (err) {
    note.remove();
    if (err.kind !== "aborted") {
      appendEntry(entryHtml({ kind: "notice",
        text: `The secret outline couldn't be prepared: ${err.message} ${midway ? "" : "The adventure will begin without one; you can prepare it later in Settings."}` }));
    }
    console.error(err);
    return false;
  } finally {
    abort = null;
    setBusy(false);
    updateCost();
  }
}

// regenerating: the latest turn has been rolled back and is being written again; the new
// reply is added as another version of it instead of as a new turn.
// Events since the player's latest message: any journal changes the GM claimed but didn't record.
function missedSinceLastPlayer(log) {
  const out = [];
  for (let i = log.length - 1; i >= 0 && log[i].kind !== "player"; i--) if (log[i].missedJournal) out.push(...log[i].missedJournal);
  return out;
}

// Takes out any mechanics block the GM wrote itself (from the story shown and the story kept),
// and notes journal changes it claimed there without calling update_journal.
function cleanTurn(r, before) {
  const gmText = r.events.filter((e) => e.kind === "gm").map((e) => e.text).join("\n");
  const missed = r.events.some((e) => e.kind === "journal") ? [] : claimedJournal(gmText);
  r.events = r.events.map((e) => e.kind === "gm" ? { ...e, text: stripMechanics(e.text) } : e).filter((e) => e.kind !== "gm" || e.text);
  if (missed.length) r.events.push({ kind: "notice", text: "The Game Master described journal changes without recording them. It will be reminded next turn.", missedJournal: missed });
  for (const m of r.messages.slice(before)) {
    if (m.role !== "assistant" || !Array.isArray(m.content)) continue;
    m.content = m.content.map((b) => b.type === "text" ? { ...b, text: stripMechanics(b.text) } : b).filter((b) => b.type !== "text" || b.text);
    if (!m.content.length) m.content = [{ type: "text", text: "…" }];
  }
}

async function takeTurn(text, { hidden = false, regenerating = false } = {}) {
  if (busy) return;
  if (!isReady(settings)) { openSettings(); return; }
  setBusy(true);
  const playerEv = hidden ? null : { kind: "player", text };
  if (playerEv) appendEntry(entryHtml(playerEv));
  let thinkingEl = null;
  const els = new Map();
  follow = true;
  abort = new AbortController();

  const ui = {
    thinking(on) {
      if (on && !thinkingEl) thinkingEl = appendEntry(`<div class="entry thinking">${esc(narrator())} is thinking</div>`);
      if (!on && thinkingEl) { thinkingEl.remove(); thinkingEl = null; }
    },
    gmText(ev) {
      const isNew = !els.has(ev);
      if (isNew) els.set(ev, appendEntry(`<div class="entry gm"></div>`));
      els.get(ev).innerHTML = paragraphs(stripMechanics(ev.text));
      if (isNew) replyStarted(els.get(ev)); else scrollDown();
    },
    event(ev) { replyStarted(appendEntry(entryHtml(ev))); },
    sheet(ch) { renderSheet(ch); },
  };

  try {
    if (!regenerating) {
      // A failed chapter isn't a failed turn: the whole story is sent instead, and it's tried again next turn.
      try { await writeChapters(abort.signal); } catch (err) { if (abort.signal.aborted) throw err; console.warn("No chapter written:", err); }
    }
    // If the Game Master described journal changes last turn without recording them, remind it.
    const note = missedJournalNote(missedSinceLastPlayer(campaign.log));
    const before = campaign.messages.length;
    const r = await playTurn({ campaign, settings, playerText: note ? `${note}\n\n${text}` : text, signal: abort.signal, ui });
    cleanTurn(r, before);
    if (!regenerating) {
      campaign.checkpoints = [...(campaign.checkpoints ?? []), {
        messages: campaign.messages.length, log: campaign.log.length,
        character: campaign.character, secrets: campaign.secrets, cost: campaign.cost, text: hidden ? "" : text,
      }].slice(-50);
      delete campaign.swipes; // the choice of version for the previous turn is now fixed
    }
    campaign.messages = r.messages;
    campaign.character = r.character;
    campaign.secrets = r.secrets;
    campaign.log = [...campaign.log, ...(playerEv ? [playerEv] : []), ...r.events];
    campaign.cost = (campaign.cost ?? 0) + r.cost;
    if (regenerating) {
      const s = campaign.swipes;
      s.versions.push(currentVersion(lastCheckpoint(), true));
      if (s.versions.length > MAX_VERSIONS) s.versions.splice(0, s.versions.length - MAX_VERSIONS);
      s.current = s.versions.length - 1;
    }
    await saveCampaign(campaign);
    keepPlace(renderLog); // the player stays where they are reading
    renderSheet(campaign.character);
  } catch (err) {
    // Nothing was saved: put the story back as it was and give the player their text back.
    // (When regenerating, the version that was showing comes back.)
    follow = true;
    if (regenerating) applyVersion(campaign.swipes.current);
    renderLog();
    renderSheet(campaign.character);
    if (!hidden && !regenerating) $("#action").value = text;
    if (err.kind !== "aborted") {
      appendEntry(entryHtml({ kind: "notice", text: regenerating ? `The turn couldn't be written again: ${err.message}` : err.message }));
      if (hidden && !regenerating) appendEntry(`<div class="entry"><button id="btn-retry-open" class="primary">Try starting ${chatting() ? "the conversation" : "the adventure"} again</button></div>`)
        .querySelector("button").addEventListener("click", () => takeTurn(openingText(), { hidden: true }));
    }
    if (err.kind === "auth") openSettings();
    console.error(err);
  } finally {
    abort = null;
    follow = true;
    setBusy(false);
    updateCost();
  }
  offerGrowth(); // a level reached this turn may bring a choice
}

// ---------- level-up choices (levels.js) ----------
// The player's growth choice at levels 4 and 8. It's made between turns, so it's put on the
// current sheet, on the version of the latest turn that's showing, and on the sheet from before
// that turn when the level was already reached then (so Undo keeps it).
const putOff = new Set(); // choices the player chose to make later, this session
async function offerGrowth(asked = false) {
  if (!campaign || busy || chatting()) return;
  const level = pendingGrowth(campaign.character)[0];
  const id = `${campaign.id}:${level}`;
  if (!level || (!asked && putOff.has(id))) return;
  const choice = await askGrowth(campaign.character, level);
  if (!choice) { putOff.add(id); return; }
  if (!campaign || busy || pendingGrowth(campaign.character)[0] !== level) return;
  const apply = (from) => { const ch = ensureCharacter(structuredClone(from), campaign.setup); applyGrowth(ch, level, choice); return ch; };
  let ch;
  try { ch = apply(campaign.character); }
  catch (e) { appendEntry(entryHtml({ kind: "notice", text: e.message })); return; }
  campaign.character = ch;
  const s = swipes();
  if (s) s.versions[s.current].character = ch;
  const cp = lastCheckpoint();
  if (cp?.character && pendingGrowth(ensureCharacter(structuredClone(cp.character), campaign.setup)).includes(level)) cp.character = apply(cp.character);
  renderSheet(ch);
  try { await saveCampaign(campaign); }
  catch { appendEntry(entryHtml({ kind: "notice", text: "Your choice couldn't be saved just now." })); }
  offerGrowth(asked); // another choice may be waiting (a hero who started high)
}
$("#sheet").addEventListener("click", (e) => { if (e.target.closest(".btn-growth")) offerGrowth(true); });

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
  rollBack(cp); // drops only the notes that turn added (the outline itself is kept, even if rewritten since)
  campaign.checkpoints = campaign.checkpoints.slice(0, -1);
  delete campaign.swipes; // every version of the undone turn goes with it
  campaign.cost = cp.cost;   // the money was spent, but this keeps the counter tied to the story
  await saveCampaign(campaign);
  renderLog();
  renderSheet(campaign.character);
  setBusy(false);
  updateCost();
  if (cp.text) $("#action").value = cp.text;
  else takeTurn(openingText(), { hidden: true }); // undoing the opening scene re-rolls it
});

$("#btn-home").addEventListener("click", () => { if (!busy) renderHome(); });

// ---------- settings ----------
$("#set-model").innerHTML = Object.entries(MODELS).map(([id, m]) => `<option value="${id}">${esc(m.label)}</option>`).join("");

function renderSecrets() {
  $("#secrets-box").hidden = !campaign;
  if (!campaign) return;
  const sec = campaign.secrets;
  $("#secrets-status").textContent = sec.outline
    ? `Prepared. The Game Master consults it every turn${sec.notes.length ? `, along with ${sec.notes.length} fact${sec.notes.length === 1 ? "" : "s"} it has noted during play` : ""}.`
    : `This adventure has no secret outline yet${sec.notes.length ? ` (the Game Master has noted ${sec.notes.length} fact${sec.notes.length === 1 ? "" : "s"})` : ""}.`;
  $("#btn-outline").textContent = sec.outline ? "Rewrite it from the story so far" : campaign.log.length ? "Prepare one from the story so far" : "Prepare one now";
  $("#btn-outline").disabled = busy;
  $("#secret-view").hidden = !sec.outline && !sec.notes.length;
  $("#secret-view").open = false;
  $("#secret-text").textContent = chatting()
    ? sec.notes.map((n) => `- ${n}`).join("\n")
    : (sec.outline || "(No outline.)") + (sec.notes.length ? `\n\nNOTED DURING PLAY\n${sec.notes.map((n) => `- ${n}`).join("\n")}` : "");
}

$("#btn-outline").addEventListener("click", async () => {
  if (campaign.secrets.outline && !confirm("Replace the secret outline with a new one that fits the story so far? Notes from play are folded into it.")) return;
  $("#settings").close();
  await prepareOutline();
});

// OpenRouter: the model list comes from openrouter.ai, so it's always current.
let orModels = [];
function showProvider() {
  const or = $("#set-provider").value === "openrouter";
  $("#anthropic-settings").hidden = or;
  $("#openrouter-settings").hidden = !or;
  if (or && !orModels.length) loadOrModels();
}
async function loadOrModels() {
  $("#or-model-info").textContent = "Loading OpenRouter's model list…";
  try {
    orModels = await fetchModels();
    $("#or-models").innerHTML = orModels.map((m) => `<option value="${esc(m.id)}">${esc(m.name)} · ${esc(priceLabel(m))}</option>`).join("");
    if (!$("#set-or-model").value) {
      const pick = orModels.find((m) => m.id.startsWith("anthropic/claude-sonnet")) ?? orModels.find((m) => m.id.startsWith("anthropic/"));
      if (pick) $("#set-or-model").value = pick.id;
    }
  } catch (err) {
    console.error(err);
  }
  describeOrModel();
}
function describeOrModel() {
  const id = $("#set-or-model").value.trim();
  const m = orModels.find((x) => x.id === id);
  $("#or-model-info").textContent = !orModels.length
    ? "The model list couldn't be loaded, but you can type a model ID from openrouter.ai/models."
    : !id ? `${orModels.length} models can use the game's dice. Type to search, e.g. "claude", "gpt", "gemini".`
    : m ? `${m.name}: ${priceLabel(m)}. ${m.reasoning ? "Uses the thinking effort below." : "Doesn't use the thinking effort setting."}`
    : "That model isn't in the list of models that can use the game's dice, so it probably won't work.";
}
$("#set-provider").addEventListener("change", showProvider);
$("#set-or-model").addEventListener("input", describeOrModel);

function openSettings() {
  renderSecrets();
  if (campaign) {
    $("#set-names").innerHTML = namesOptionsHtml(campaign.setup); $("#set-names").value = campaign.setup.names ?? "auto";
    $("#set-difficulty").value = difficultyOf(campaign.setup);
  }
  $("#set-provider").value = settings.provider === "openrouter" ? "openrouter" : "anthropic";
  $("#set-key").value = settings.apiKey ?? "";
  $("#set-or-key").value = settings.orKey ?? "";
  $("#set-or-model").value = settings.orModel ?? "";
  showProvider();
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
  settings = {
    provider: $("#set-provider").value,
    apiKey: $("#set-key").value.trim(), model: $("#set-model").value,
    orKey: $("#set-or-key").value.trim(), orModel: $("#set-or-model").value.trim(),
    effort: $("#set-effort").value,
  };
  saveSettings(settings);
  if (campaign && ($("#set-names").value !== (campaign.setup.names ?? "auto") || $("#set-difficulty").value !== difficultyOf(campaign.setup))) {
    campaign.setup.names = $("#set-names").value;
    campaign.setup.difficulty = $("#set-difficulty").value;
    renderSheet(campaign.character); // luck points follow the difficulty
    saveCampaign(campaign);
  }
  $("#key-warning").hidden = isReady(settings);
  if (isReady(settings) && campaign && !campaign.log.length && !busy && $("#btn-begin")) beginAdventure();
});

$("#new-form .names-select").innerHTML = namesOptionsHtml(null);
renderNewStats();
renderHome();
