// AI Adventure, the version that runs as a page inside Claude.
// Claude answers through the player's own Claude account (the "sample" capability),
// and campaigns are saved in the page's private database (the "db" capability).
import { CLASSES, rollAbilityScores, makeCharacter, sheetText, ensureCharacter, difficultyOf, DIFFICULTIES } from "./rules.js";
import { TOOLS, systemPrompt, outlinePrompt } from "./prompt.js";
import { scrollToEnd, showStart, showLatestTurn, nudge } from "./scroll.js";
import { executeTool } from "./engine.js";
import { styleFromOutline, freshNamesText, namesOptionsHtml } from "./names.js";
import { classInfoHtml, esc, entryHtml, sheetHtml, statsHtml, swipeBarHtml } from "./ui.js";
import { journalHtml, chaptersHtml } from "./journal.js";
import { stripMechanics, claimedJournal, appRecord, missedJournalNote } from "./mechanics.js";
import { mapHtml } from "./places.js";
import { pendingGrowth, applyGrowth } from "./levels.js";
import { askGrowth } from "./levelup.js";
import { isChat, CHAT_TOOLS, CHAT_OPENING, chatTool, chatSystemPrompt, personaText, chatSheetHtml, makePersona, ensurePersona, firstMessage } from "./chat.js";
import { setupChatForm } from "./chat-ui.js";
import { chapterPrompt, mergePrompt, parseChapter, mergeCount, chaptersEnd, memoryOf } from "./chapters.js";

const $ = (sel) => document.querySelector(sel);
const OPENING = "Begin the adventure: introduce my character's situation and set the opening scene.";
// Adventure or character chat (chat.js): what differs between them.
const chatting = () => isChat(campaign?.setup);
const openingText = () => (chatting() ? CHAT_OPENING : OPENING);
const narrator = () => (chatting() ? campaign.setup.ai.name : "The Game Master");
const ensureSide = (ch) => (chatting() ? ensurePersona(ch) : ensureCharacter(ch, campaign.setup));
const HISTORY_BUDGET = 200_000; // bytes of past story sent each turn (the limit is 256 KiB)
const OUTLINE_STORY_BUDGET = 150_000; // bytes of story sent when preparing an outline mid-adventure

let sample = null, toolsOk = false, maxTools = TOOLS.length;
let store = null;          // where campaigns are saved
let campaign = null;       // {id, title, created, updated, setup, character, turns: [...]}
let busy = false, abort = null;
let newScores = rollAbilityScores();
let settings = { tier: "default", effort: "medium" };
try { settings = { ...settings, ...JSON.parse(localStorage.getItem("ai-adventure.claude-settings")) }; } catch {}

// ---------- saving ----------
// One document per campaign (sheet and setup) and one per turn, all in the player's
// private area of the database, so no document grows without limit.
function dbStore(db, uid) {
  const root = `data/users/${uid}`;
  const turns = (cid) => db.doc(`${root}/${cid}`).collection("turns");
  const turnId = (n) => `t${String(n).padStart(6, "0")}`;
  const meta = ({ turns: _t, ...m }) => m;
  let libReady = false;
  return {
    persistent: true,
    // The database hands back read-only objects; copy them so the game can update them
    // (older saves need new fields such as skills and spells added when they're opened).
    async list() { return (await db.collection(root).get()).docs.filter((d) => d.id !== "_library").map((d) => ({ id: d.id, ...structuredClone(d.data()) })); },
    // The player's own characters and personas for chats, in one "library" record beside the adventures.
    async listLib(kind) { return (await db.doc(`${root}/_library`).collection(kind).get()).docs.map((d) => ({ id: d.id, ...structuredClone(d.data()) })); },
    async saveLib(kind, item) {
      if (!libReady) { await db.doc(`${root}/_library`).set({ kind: "library" }); libReady = true; }
      await db.doc(`${root}/_library`).collection(kind).doc(item.id).set(item);
    },
    removeLib: (kind, id) => db.doc(`${root}/_library`).collection(kind).doc(id).delete(),
    async load(id) {
      const [m, t] = await Promise.all([db.doc(`${root}/${id}`).get(), turns(id).orderBy("n").limit(1000).get()]);
      return m.exists ? { id, ...structuredClone(m.data()), turns: t.docs.map((d) => structuredClone(d.data())) } : null;
    },
    saveMeta: (c) => db.doc(`${root}/${c.id}`).set({ ...meta(c), updated: Date.now() }),
    addTurn: (c, t) => turns(c.id).doc(turnId(t.n)).set(t),
    removeTurn: (c, t) => turns(c.id).doc(turnId(t.n)).delete(),
    async remove(c) {
      for (const t of c.turns) await turns(c.id).doc(turnId(t.n)).delete();
      await db.doc(`${root}/${c.id}`).delete();
    },
  };
}

function memoryStore() {
  const all = new Map();
  const lib = {};
  return {
    persistent: false,
    async list() { return [...all.values()]; },
    async listLib(kind) { return [...(lib[kind] ?? new Map()).values()].map((x) => structuredClone(x)); },
    async saveLib(kind, item) { (lib[kind] ??= new Map()).set(item.id, structuredClone(item)); },
    async removeLib(kind, id) { lib[kind]?.delete(id); },
    async load(id) { return all.get(id) ? structuredClone(all.get(id)) : null; },
    async saveMeta(c) { all.set(c.id, structuredClone({ ...c, turns: all.get(c.id)?.turns ?? [], updated: Date.now() })); },
    async addTurn(c, t) { all.get(c.id).turns.push(structuredClone(t)); },
    async removeTurn(c, t) { const x = all.get(c.id); x.turns = x.turns.filter((y) => y.n !== t.n); },
    async remove(c) { all.delete(c.id); },
  };
}

// ---------- start-up ----------
async function start() {
  renderNewStats();
  setStatus("Connecting to Claude…");
  if (!window.claude) {
    setStatus("This page only works inside Claude. Open it from claude.ai or the Claude app.");
    $("#btn-new").disabled = true;
    return;
  }
  const [s, db, user] = await Promise.all([claude.use("sample"), claude.use("db"), claude.use("user")]);
  sample = s;
  if (!sample) {
    setStatus("Claude isn't available to this page right now, so the game can't run here.");
    $("#btn-new").disabled = true;
    return;
  }
  const limits = await sample.limits().catch(() => null);
  toolsOk = !!limits?.tools;
  maxTools = Math.min(TOOLS.length, limits?.tools?.maxCount ?? TOOLS.length);
  const uid = user ? await user.id().catch(() => null) : null;
  store = db && uid ? dbStore(db, uid) : memoryStore();
  setStatus(store.persistent ? "" : "Saving isn't available right now, so an adventure started now is lost when you close this page.");
  renderHome();
}

function setStatus(text) { $("#status").textContent = text; $("#status").hidden = !text; }

// ---------- views ----------
function show(view) {
  for (const v of document.querySelectorAll(".view")) v.hidden = v.id !== `view-${view}`;
  $("#campaign-title").textContent = view === "play" && campaign ? campaign.title : "";
}

async function renderHome() {
  campaign = null;
  show("home");
  let list = [];
  try { list = (await store.list()).sort((a, b) => b.updated - a.updated); }
  catch { setStatus("Your saved adventures couldn't be loaded. Try reloading the page."); }
  $("#no-campaigns").hidden = list.length > 0;
  $("#campaign-list").innerHTML = list.map((c) => `
    <li>
      <div class="grow">
        <div>${esc(c.title)}</div>
        <div class="meta">${isChat(c.setup) ? `A conversation with ${esc(c.setup.ai?.name)}, as ${esc(c.character.name)}` : `${esc(c.character.name)}, level ${Number(c.character.level)} ${esc(c.character.cls)}`} ·
          last played ${new Date(c.updated).toLocaleDateString()}</div>
      </div>
      <button data-play="${esc(c.id)}" class="primary">Play</button>
      <button data-delete="${esc(c.id)}" class="danger">Delete</button>
    </li>`).join("");
}

function ask(text, yes = "Delete") {
  return new Promise((resolve) => {
    const d = $("#confirm");
    $("#confirm-text").textContent = text;
    $("#confirm-yes").textContent = yes;
    d.returnValue = "";
    d.addEventListener("close", () => resolve(d.returnValue === "yes"), { once: true });
    d.showModal();
  });
}

$("#campaign-list").addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  const c = await store.load(b.dataset.play || b.dataset.delete);
  if (!c) return renderHome();
  if (b.dataset.play) {
    try { openCampaign(c); }
    catch (err) { console.error(err); renderHome(); setStatus(`That adventure couldn't be opened (${err.message}). Please tell Claude in the chat.`); }
  }
  else if (await ask(`Delete "${c.title}" for good? This can't be undone.`)) { await store.remove(c); renderHome(); }
});

// ---------- new adventure ----------
$("#cls-select").innerHTML = Object.keys(CLASSES).map((c) => `<option>${c}</option>`).join("");
const showClassInfo = () => { $("#class-info").innerHTML = classInfoHtml($("#cls-select").value); };
$("#cls-select").addEventListener("change", showClassInfo);
function renderNewStats() { $("#stats-grid").innerHTML = statsHtml(newScores); }
$("#btn-reroll").addEventListener("click", () => { newScores = rollAbilityScores(); renderNewStats(); });
$("#btn-new").addEventListener("click", () => { $("#new-form").reset(); newScores = rollAbilityScores(); renderNewStats(); showClassInfo(); showMode(); show("new"); });

// Adventure or character chat: only the chosen side of the form is shown, checked and sent.
const chatForm = setupChatForm({ getStore: () => store, ask });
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
  const custom = f.get("world") === "custom";
  const name = f.get("name").trim();
  const c = {
    id: crypto.randomUUID(),
    title: `${name}'s adventure`,
    created: Date.now(),
    setup: { style: f.get("style"), world: custom ? (f.get("extra").trim() || "A setting of the player's choosing") : f.get("world"), extra: custom ? "" : f.get("extra").trim(), names: f.get("names") || "auto",
      difficulty: f.get("difficulty") || "standard", startLevel: Number(f.get("startLevel")) || 1 },
    character: makeCharacter({ name, cls: f.get("cls"), concept: f.get("concept").trim(), scores: newScores, level: Number(f.get("startLevel")) || 1, difficulty: f.get("difficulty") || "standard" }),
    secrets: { outline: "", notes: [] },
    turns: [],
  };
  try { await store.saveMeta(c); } catch { setStatus("The adventure couldn't be saved."); return renderHome(); }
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
  if (savePersona) await store.saveLib("personas", { ...persona, updated: Date.now() }).catch(() => {});
  const c = {
    id: crypto.randomUUID(),
    title: `${persona.name} and ${ai.name}`,
    created: Date.now(),
    setup: { mode: "chat", ai, persona: { name: persona.name, appearance: persona.appearance, background: persona.background }, extra, world: `A conversation with ${ai.name}`, names: "auto" },
    character: makePersona(persona),
    secrets: { outline: "", notes: [] },
    turns: [],
  };
  try { await store.saveMeta(c); } catch { setStatus("The conversation couldn't be saved."); return renderHome(); }
  openCampaign(c);
  beginAdventure();
}

// ---------- playing ----------
function turnEntries(t) {
  return [...(t.player ? [{ kind: "player", text: t.player }] : []), ...t.events];
}

// Draw the character sheet, with luck points as this adventure's difficulty sets them.
function renderSheet(ch) {
  const c = Object.isFrozen(ch) ? structuredClone(ch) : ch; // stored snapshots are read-only
  if (chatting()) {
    ensurePersona(c);
    $("#sheet").innerHTML = chatSheetHtml(campaign.setup);
    $("#journal").innerHTML = journalHtml(c);
    $("#chapters").innerHTML = chaptersHtml(campaign?.chapters);
    return;
  }
  ensureCharacter(c, campaign?.setup);
  $("#sheet").innerHTML = sheetHtml(c);
  $("#journal").innerHTML = journalHtml(c);
  $("#map").innerHTML = mapHtml(c);
  $("#chapters").innerHTML = chaptersHtml(campaign?.chapters);
}

// The player's own notes, in the journal tab: saved as they type, and read by the Game Master.
let notesTimer = null;
$("#player-notes").addEventListener("input", () => {
  if (!campaign) return;
  campaign.playerNotes = $("#player-notes").value;
  clearTimeout(notesTimer);
  const c = campaign;
  notesTimer = setTimeout(() => store.saveMeta(c).catch(() => {}), 600);
});

// ---------- chapters of the story so far (chapters.js) ----------
// When the turns sent in full pass CHAPTER_TRIGGER bytes, the oldest of them (about
// CHAPTER_SIZE, never the last KEEP_TURNS) are written up as a chapter, which is sent
// instead from then on. The turns themselves stay saved; Undo only touches the last one.
const CHAPTER_TRIGGER = 100_000, CHAPTER_SIZE = 40_000, KEEP_TURNS = 8;
const turnBytes = (t) => bytes(t.player || "") + bytes(t.gm || "");

async function writeChapters(signal) {
  for (let round = 0; round < 3; round++) {
    const start = chaptersEnd(campaign), turns = campaign.turns;
    const limit = turns.length - KEEP_TURNS;
    const total = (a, b) => turns.slice(a, b).reduce((n, t) => n + turnBytes(t), 0);
    // Wait until there's a whole chapter's worth of older turns, so chapters aren't written every turn.
    if (limit <= start || total(start) < CHAPTER_TRIGGER || total(start, limit) < CHAPTER_SIZE) return;
    let end = start, used = 0;
    while (end < limit && used < CHAPTER_SIZE) used += turnBytes(turns[end++]);
    const note = document.createElement("div");
    note.className = "entry thinking";
    note.textContent = "The Game Master is writing up the earlier story as a chapter";
    $("#log").append(note);
    try {
      const story = turns.slice(start, end).map((t) => `${t.player ? `PLAYER: ${t.player}` : "(The adventure begins.)"}\n\nGAME MASTER: ${stripMechanics(t.gm)}`).join("\n\n");
      const chapters = campaign.chapters ?? [];
      const opts = { signal, cache: false, modelTier: "default", effort: "low" };
      const r = await sample(chapterPrompt(campaign.setup, campaign.character, story, chapters), opts);
      let next = [...chapters, { ...parseChapter(r.text), through: end }];
      const n = mergeCount(next);
      if (n) {
        const m = await sample(mergePrompt(campaign.setup, campaign.character, next.slice(0, n)), opts);
        next = [{ ...parseChapter(m.text), through: next[n - 1].through }, ...next.slice(n)];
      }
      campaign.chapters = next;
      await store.saveMeta(campaign).catch(() => {});
      $("#chapters").innerHTML = chaptersHtml(campaign.chapters);
    } finally {
      note.remove();
    }
  }
}

function openCampaign(c) {
  campaign = c;
  document.body.classList.toggle("chat-mode", isChat(c.setup));
  if (isChat(c.setup) && $("#map-tab")) { $("#map-tab").hidden = true; document.querySelector(".tabs [data-tab=sheet]")?.click(); }
  $("#action").placeholder = isChat(c.setup) ? "What do you say or do? (Enter to send, Shift+Enter for a new line)" : "What do you do? (Enter to send, Shift+Enter for a new line)";
  ensureSide(c.character);
  c.secrets ??= { outline: "", notes: [] };
  c.secrets.notes ??= [];
  $("#player-notes").value = c.playerNotes ?? "";
  renderTurns();
  renderSheet(c.character);
  show("play");
  setBusy(false);
  showLatestTurn(); // pick up reading at the start of the last reply
  $("#action").focus({ preventScroll: true });
  if (c.turns.length && !c.secrets.outline && !isChat(c.setup)) {
    $("#log").insertAdjacentHTML("beforeend", entryHtml({ kind: "notice",
      text: "Tip: this adventure began before secret outlines existed. To help the Game Master keep its mysteries straight, open Settings and choose “Prepare one from the story so far”." }));
  }
  if (!c.turns.length) {
    $("#log").insertAdjacentHTML("beforeend", `<div class="entry"><button class="primary" id="btn-begin">${isChat(c.setup) ? "Begin the conversation" : "Begin the adventure"}</button></div>`);
    $("#btn-begin").addEventListener("click", beginAdventure);
  }
}

// A new adventure: the Game Master prepares the secret outline, then sets the opening scene.
async function beginAdventure() {
  $("#btn-begin")?.closest(".entry").remove();
  if (chatting()) return beginChat();
  if (!campaign.secrets.outline) await prepareOutline();
  takeTurn(OPENING, { opening: true });
}

// A chat begins with the character's first message as written, or, without one, an opening the AI writes.
async function beginChat() {
  const first = firstMessage(campaign.setup);
  if (!first) return takeTurn(CHAT_OPENING, { opening: true });
  const turn = { n: 0, player: null, events: [{ kind: "gm", text: first }], gm: first,
    characterBefore: campaign.character, notesBefore: campaign.secrets.notes.length, at: Date.now() };
  campaign.turns.push(turn);
  renderTurns();
  try { await store.addTurn(campaign, turn); await store.saveMeta(campaign); }
  catch { $("#log").insertAdjacentHTML("beforeend", entryHtml({ kind: "notice", text: "The conversation couldn't be saved just now." })); }
  $("#action").focus({ preventScroll: true });
}

// While a turn is waiting for the Game Master, the story follows the newest entry. When the
// reply begins, its start is shown at the top and the page stops moving, so the player reads
// from the top at their own pace.
let follow = true;
function scrollDown() { if (follow) scrollToEnd(); else nudge(); }

function renderTurns() {
  $("#log").innerHTML = campaign.turns.flatMap(turnEntries).map(entryHtml).join("") + swipeBar();
}

// ---------- versions of the latest turn ----------
// The latest turn can keep several versions: turn.alts = [{events, gm, character, notes, rerolled}]
// with turn.current the one in use. Each version keeps the sheet and secret notes as they were
// after it. Once the next turn is played, the choice is fixed and the other versions are dropped.
const MAX_VERSIONS = 10;

function swipeBar() {
  const t = campaign.turns.at(-1);
  if (!t) return "";
  return t.alts ? swipeBarHtml(t.current, t.alts.length, t.alts[t.current].rerolled) : swipeBarHtml(0, 1, false);
}

async function regenerate() {
  const last = campaign?.turns.at(-1);
  if (!last || busy) return;
  const alts = last.alts ?? [{ events: last.events, gm: last.gm, missedJournal: last.missedJournal, character: campaign.character, notes: campaign.secrets.notes, rerolled: false }];
  const current = last.current ?? 0;
  const restore = () => { // put the version that was showing back
    campaign.turns.push(last);
    campaign.character = alts[current].character;
    campaign.secrets.notes = alts[current].notes;
    renderTurns();
    renderSheet(campaign.character);
  };
  campaign.turns.pop();
  campaign.character = last.characterBefore;
  campaign.secrets.notes = campaign.secrets.notes.slice(0, last.notesBefore ?? campaign.secrets.notes.length);
  renderTurns();
  renderSheet(campaign.character);
  await takeTurn(last.player ?? openingText(), { opening: !last.player, regen: { last, alts, restore } });
}

async function showVersion(i) {
  const t = campaign.turns.at(-1);
  if (!t?.alts || i < 0 || i >= t.alts.length) return;
  const v = t.alts[i];
  Object.assign(t, { events: v.events, gm: v.gm, missedJournal: v.missedJournal, current: i });
  if (!v.missedJournal) delete t.missedJournal;
  campaign.character = v.character;
  campaign.secrets.notes = v.notes;
  renderTurns();
  renderSheet(campaign.character);
  showLatestTurn();
  try {
    await store.addTurn(campaign, t);
    await store.saveMeta(campaign);
  } catch {
    $("#log").insertAdjacentHTML("beforeend", entryHtml({ kind: "notice", text: "Your choice of version couldn't be saved just now." }));
  }
}

$("#log").addEventListener("click", (e) => {
  const b = e.target.closest("#swipes button");
  if (!b || busy) return;
  if ("regen" in b.dataset) regenerate();
  else showVersion(campaign.turns.at(-1).current + Number(b.dataset.swipe));
});

function setBusy(on) {
  busy = on;
  for (const b of document.querySelectorAll("#swipes button")) b.disabled = on || b.dataset.edge === "1";
  $("#btn-send").disabled = on;
  $("#btn-undo").disabled = on || !campaign?.turns.length;
  $("#btn-stop").hidden = !on;
}

// Splits Claude's answer at the points where a tool ran, so dice cards appear where they happened.
function interleave(text, marks) {
  const out = [];
  let pos = 0;
  for (const m of marks) {
    const seg = stripMechanics(text.slice(pos, m.at));
    if (seg) out.push({ kind: "gm", text: seg });
    out.push(m.ev);
    pos = Math.max(pos, m.at);
  }
  const rest = stripMechanics(text.slice(pos));
  if (rest) out.push({ kind: "gm", text: rest });
  return out;
}


const bytes = (s) => new TextEncoder().encode(s).length;

// The story so far as plain text, newest part kept if it's too long.
function storyText() {
  const parts = [];
  let used = 0;
  for (let i = campaign.turns.length - 1; i >= chaptersEnd(campaign); i--) { // older turns are in the chapters
    const t = campaign.turns[i];
    const part = `${t.player ? `PLAYER: ${t.player}\n\n` : ""}GAME MASTER: ${stripMechanics(t.gm)}`;
    if (used + bytes(part) > OUTLINE_STORY_BUDGET) { parts.unshift("(The earliest part of the story is left out.)"); break; }
    used += bytes(part);
    parts.unshift(part);
  }
  const chapters = (campaign.chapters ?? []).map((c, i) => `CHAPTER ${i + 1}: ${c.title}\n${c.text}`);
  return [...chapters, ...parts].join("\n\n");
}

// Asks the Game Master to write the hidden outline: for a new adventure, or to fit the story so far.
async function prepareOutline() {
  if (!campaign || busy) return false;
  setBusy(true);
  const c = campaign;
  const note = document.createElement("div");
  note.className = "entry thinking";
  note.textContent = c.turns.length ? "The Game Master is studying the story and preparing a secret outline" : "The Game Master is preparing your adventure";
  $("#log").append(note);
  scrollDown();
  abort = new AbortController();
  try {
    const { text } = await sample(outlinePrompt(c.setup, c.character, c.turns.length ? storyText() : "", c.turns.length ? c.secrets : null), {
      signal: abort.signal, cache: false, modelTier: settings.tier, effort: settings.effort,
    });
    c.secrets = { outline: text.trim(), notes: c.turns.length ? [] : c.secrets.notes };
    if ((c.setup.names ?? "auto") === "auto" && !c.setup.namesChosen) c.setup.namesChosen = styleFromOutline(text) ?? undefined;
    await store.saveMeta(c).catch(() => {});
    note.remove();
    if (c.turns.length) $("#log").insertAdjacentHTML("beforeend", entryHtml({ kind: "change", changes: ["🔒 The Game Master has prepared a secret outline."] }));
    return true;
  } catch (e) {
    note.remove();
    if (e?.code !== "cancelled") {
      $("#log").insertAdjacentHTML("beforeend", entryHtml({ kind: "notice",
        text: `The secret outline couldn't be prepared: ${errorText(e)} ${c.turns.length ? "" : "The adventure will begin without one; you can prepare it later in Settings."}` }));
    }
    return false;
  } finally {
    abort = null;
    setBusy(false);
    scrollDown();
  }
}

// Claude keeps no memory between turns, so each turn sends the rules and as much
// of the story as fits, newest first, followed by the sheet and the player's action.
function buildInput(text, secrets) {
  const chat = chatting();
  const sideText = () => chat ? `<persona>\n${personaText(campaign.character)}\n</persona>` : `<character_sheet>\n${sheetText(campaign.character)}\n</character_sheet>`;
  let rules = (chat ? chatSystemPrompt(campaign.setup, secrets, memoryOf(campaign)) : systemPrompt(campaign.setup, secrets, memoryOf(campaign))) + `

ABOUT THIS APP
- Your reply is shown straight to the player as the story. Write only narration and dialogue.
- Before each player message, the app adds an <app_record> of the rolls and sheet and journal changes from your previous turn, and sometimes an <app_note>. They're written by the app for you alone. Never write records, tags or summaries of rolls, the sheet or the journal yourself: the tools make those changes, and writing them doesn't.
${toolsOk || chat ? "" : "- The rules tools are unavailable on this device: decide uncertain outcomes fairly yourself using the numbers on the sheet, and say plainly when the character fails or is hurt.\n"}${chat ? "- The player's latest message begins with their persona and journal in <persona> tags.\n" : ""}`;
  // Each past turn: the player's message (after the app's record of the turn before it), then
  // the Game Master's narration alone.
  const record = (t) => { const r = t && appRecord(t.events); return r ? `<app_record>\n${r}\n</app_record>\n\n` : ""; };
  const past = [];
  let used = bytes(rules) + bytes(sideText()) + bytes(text) + 2000;
  let trimmed = false;
  for (let i = campaign.turns.length - 1; i >= chaptersEnd(campaign); i--) { // older turns are in the chapters
    const t = campaign.turns[i];
    const pair = [
      { role: "user", content: (i > chaptersEnd(campaign) ? record(campaign.turns[i - 1]) : "") + (t.player || openingText()) },
      { role: "assistant", content: stripMechanics(t.gm) || "(The story continues.)" },
    ];
    const size = bytes(pair[0].content) + bytes(pair[1].content);
    if (used + size > HISTORY_BUDGET) { trimmed = true; break; }
    used += size;
    past.unshift(...pair);
  }
  const last = campaign.turns.at(-1);
  const notes = [record(last), last?.missedJournal ? `${missedJournalNote(last.missedJournal)}\n\n` : ""].join("");
  const names = chat ? "" : freshNamesText(campaign.setup); // a few new names, drawn at random in the world's style
  if (trimmed) rules += "- Part of the story before the newest turns has been trimmed to fit. Rely on THE STORY SO FAR, the journal and the notes in the character sheet for older facts, and stay consistent with what follows.\n";
  return [
    { role: "user", content: rules },
    ...past,
    { role: "user", content: `${notes}${sideText()}\n\n${names ? `${names}\n\n` : ""}${text}` },
  ];
}

const ERRORS = {
  not_granted: "This page needs your permission to use Claude. Reload the page and choose Allow.",
  sampling_disabled: "Claude isn't available to this page for your account.",
  session_expired: "Your Claude sign-in has expired. Sign in again, then reload this page.",
  refused: "Claude declined to continue this scene. Try a different action.",
  empty_completion: "The Game Master didn't reply. Try again, perhaps with a simpler action.",
  prompt_too_large: "The story is too long to send. Please tell Claude in the chat; this needs a fix.",
  upstream_error: "Couldn't reach Claude. Check your connection and try again.",
};
function errorText(e) {
  if (e?.code === "rate_limited") return e.reason === "usage_limit"
    ? "You've reached your Claude usage limit for now. Try again later."
    : "Too many requests at once. Wait a moment and try again.";
  // For a malformed or refused request, the message is the only clue to the cause: show it.
  const detail = e?.message ? ` ${String(e.message).slice(0, 400)}` : "";
  if (e?.code === "invalid_request" || e?.code === "transform_error") return `Claude couldn't accept the request (${e.code}).${detail}`;
  return ERRORS[e?.code] ?? `Something went wrong (${e?.code ?? e?.message ?? e}).${detail} Try again.`;
}

// regen: {last, alts, restore} when the latest turn is being written again (see regenerate).
async function takeTurn(text, { opening = false, regen = null } = {}) {
  if (busy || !campaign) return;
  setBusy(true);
  $("#btn-begin")?.closest(".entry").remove();
  $("#swipes")?.remove(); // versions are offered again once this turn is done
  const box = document.createElement("div");
  $("#log").append(box);
  const character = ensureSide(structuredClone(campaign.character));
  const secrets = structuredClone(campaign.secrets); // record_secret adds to this turn's copy
  const once = {}; // what has happened this turn, for rules that apply once a turn
  character.news = []; // the player's level-up choices go to the Game Master once, in this turn's sheet
  const marks = [];
  let full = "";
  const player = opening ? null : text;
  follow = true;
  const draw = () => {
    box.innerHTML = (player ? entryHtml({ kind: "player", text: player }) : "")
      + interleave(full, marks).map(entryHtml).join("")
      + `<div class="entry thinking">${esc(narrator())} is ${full ? "writing" : "thinking"}</div>`;
    if (follow && (full || marks.length)) {
      follow = false; // the reply has begun: show its start, then leave the page alone
      showStart(() => box.children[player ? 1 : 0]); // box is redrawn as text arrives, so look it up each time
    } else scrollDown();
  };
  draw();

  // Each tool runs in this page: engine.js applies the rules to this turn's copy of the sheet.
  const chat = chatting();
  const tools = (chat ? CHAT_TOOLS : TOOLS).slice(0, maxTools).map((t) => ({
    name: t.name, description: t.description, inputSchema: t.input_schema,
    execute(input) {
      const ctx = { secrets, difficulty: difficultyOf(campaign.setup), turn: once };
      const { result, events } = chat ? chatTool(t.name, input, character, ctx) : executeTool(t.name, input, character, ctx); // throws: Claude sees the error and corrects itself
      for (const ev of events) marks.push({ at: full.length, ev });
      renderSheet(character);
      draw();
      return result;
    },
  }));

  abort = new AbortController();
  try {
    if (!regen && !opening) {
      // A failed chapter isn't a failed turn: older turns are trimmed instead, and it's tried again next turn.
      try { await writeChapters(abort.signal); } catch (err) { if (abort.signal.aborted) throw err; console.warn("No chapter written:", err); }
    }
    const res = await sample(buildInput(text, secrets), {
      signal: abort.signal,
      onText: ({ text: t }) => { full = t; draw(); },
      ...(toolsOk ? { tools } : { cache: false }),
      modelTier: settings.tier,
      effort: settings.effort,
    });
    full = res.text;
    const events = interleave(full, marks);
    if (res.truncated) events.push({ kind: "notice", text: "The Game Master was cut off mid-reply." });
    // A journal change the Game Master wrote out instead of recording: tell the player, and remind it next turn.
    const missed = events.some((e) => e.kind === "journal") ? [] : claimedJournal(full);
    if (missed.length) events.push({ kind: "notice", text: "The Game Master described journal changes without recording them. It will be reminded next turn." });
    const turn = {
      n: campaign.turns.length, player, events,
      gm: stripMechanics(full), // narration only: the record of rolls and changes is rebuilt from events
      ...(missed.length ? { missedJournal: missed } : {}),
      characterBefore: campaign.character, notesBefore: campaign.secrets.notes.length, at: Date.now(),
    };
    const prev = campaign.turns.at(-1);
    if (regen) {
      // another version of the same turn: same place in the story, saved over it
      turn.n = regen.last.n;
      turn.alts = [...regen.alts, { events, gm: turn.gm, missedJournal: turn.missedJournal, character, notes: secrets.notes, rerolled: events.some((e) => e.kind === "roll") }].slice(-MAX_VERSIONS);
      turn.current = turn.alts.length - 1;
    }
    campaign.turns.push(turn);
    campaign.character = character;
    campaign.secrets = secrets;
    box.innerHTML = turnEntries(turn).map(entryHtml).join("") + swipeBar();
    try {
      if (!regen && prev?.alts) { // the choice for the previous turn is now fixed
        delete prev.alts; delete prev.current;
        await store.addTurn(campaign, prev);
      }
      await store.addTurn(campaign, turn);
      await store.saveMeta(campaign);
    } catch (e) {
      box.insertAdjacentHTML("beforeend", entryHtml({ kind: "notice", text: `This turn couldn't be saved (${e?.code ?? "error"}). It will be lost if you leave.` }));
    }
  } catch (e) {
    // Nothing is kept: the story and sheet go back to how they were, and the player gets their text back.
    // (When regenerating, the version that was showing comes back.)
    follow = true;
    box.remove();
    if (regen) regen.restore();
    else $("#log").insertAdjacentHTML("beforeend", swipeBar());
    renderSheet(campaign.character);
    if (!opening && !regen) $("#action").value = text;
    if (e?.code !== "cancelled") {
      $("#log").insertAdjacentHTML("beforeend", entryHtml({ kind: "notice", text: regen ? `The turn couldn't be written again: ${errorText(e)}` : errorText(e) }));
      if (opening && !regen) {
        $("#log").insertAdjacentHTML("beforeend", `<div class="entry"><button class="primary" id="btn-begin">Try starting the adventure again</button></div>`);
        $("#btn-begin").addEventListener("click", () => takeTurn(openingText(), { opening: true }));
      }
    }
    console.error(e);
  } finally {
    abort = null;
    setBusy(false);
    scrollDown();
    follow = true;
  }
  offerGrowth(); // a level reached this turn may bring a choice
}

// ---------- level-up choices (levels.js) ----------
// The player's growth choice at levels 4 and 8. It's made between turns, so it's put on the
// current sheet, on the version of the latest turn that's showing, and on the sheet from before
// that turn when the level was already reached then (so Undo keeps it).
const putOff = new Set(); // choices the player chose to make later, this session
async function offerGrowth(asked = false) {
  if (!campaign || busy) return;
  const level = pendingGrowth(campaign.character)[0];
  const id = `${campaign.id}:${level}`;
  if (!level || (!asked && putOff.has(id))) return;
  const choice = await askGrowth(campaign.character, level);
  if (!choice) { putOff.add(id); return; }
  if (!campaign || busy || pendingGrowth(campaign.character)[0] !== level) return;
  const apply = (from) => { const ch = ensureCharacter(structuredClone(from), campaign.setup); applyGrowth(ch, level, choice); return ch; };
  let ch;
  try { ch = apply(campaign.character); }
  catch (e) { $("#log").insertAdjacentHTML("beforeend", entryHtml({ kind: "notice", text: e.message })); return; }
  campaign.character = ch;
  const t = campaign.turns.at(-1);
  if (t?.alts) t.alts[t.current ?? 0].character = ch;
  const before = t?.characterBefore && ensureCharacter(structuredClone(t.characterBefore), campaign.setup);
  if (before && pendingGrowth(before).includes(level)) t.characterBefore = apply(t.characterBefore);
  renderSheet(ch);
  try {
    if (t) await store.addTurn(campaign, t);
    await store.saveMeta(campaign);
  } catch {
    $("#log").insertAdjacentHTML("beforeend", entryHtml({ kind: "notice", text: "Your choice couldn't be saved just now. It will be lost if you leave." }));
  }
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
  const t = campaign?.turns.at(-1);
  if (!t || busy) return;
  setBusy(true);
  try {
    await store.removeTurn(campaign, t);
    campaign.turns.pop();
    campaign.character = t.characterBefore;
    campaign.secrets.notes = campaign.secrets.notes.slice(0, t.notesBefore ?? campaign.secrets.notes.length);
    await store.saveMeta(campaign);
  } catch {
    $("#log").insertAdjacentHTML("beforeend", entryHtml({ kind: "notice", text: "Couldn't undo just now. Try again." }));
    return setBusy(false);
  }
  openCampaign(campaign);
  if (t.player) $("#action").value = t.player;
});

$("#btn-home").addEventListener("click", () => { if (!busy) renderHome(); });

// ---------- settings ----------
function renderSecrets() {
  $("#secrets-box").hidden = !campaign;
  if (!campaign) return;
  const sec = campaign.secrets;
  $("#secrets-status").textContent = sec.outline
    ? `Prepared. The Game Master consults it every turn${sec.notes.length ? `, along with ${sec.notes.length} fact${sec.notes.length === 1 ? "" : "s"} it has noted during play` : ""}.`
    : `This adventure has no secret outline yet${sec.notes.length ? ` (the Game Master has noted ${sec.notes.length} fact${sec.notes.length === 1 ? "" : "s"})` : ""}.`;
  $("#btn-outline").textContent = sec.outline ? "Rewrite it from the story so far" : campaign.turns.length ? "Prepare one from the story so far" : "Prepare one now";
  $("#btn-outline").disabled = busy;
  $("#secret-view").hidden = !sec.outline && !sec.notes.length;
  $("#secret-view").open = false;
  $("#secret-text").textContent = chatting()
    ? sec.notes.map((n) => `- ${n}`).join("\n")
    : (sec.outline || "(No outline.)") + (sec.notes.length ? `\n\nNOTED DURING PLAY\n${sec.notes.map((n) => `- ${n}`).join("\n")}` : "");
}

$("#btn-outline").addEventListener("click", async () => {
  if (campaign.secrets.outline && !(await ask("Replace the secret outline with a new one that fits the story so far? Notes from play are folded into it.", "Rewrite"))) return;
  $("#settings").close();
  await prepareOutline();
});

$("#btn-settings").addEventListener("click", () => {
  renderSecrets();
  if (campaign) {
    $("#set-names").innerHTML = namesOptionsHtml(campaign.setup); $("#set-names").value = campaign.setup.names ?? "auto";
    $("#set-difficulty").value = difficultyOf(campaign.setup);
  }
  $("#set-tier").value = settings.tier;
  $("#set-effort").value = settings.effort;
  $("#settings").returnValue = "";
  $("#settings").showModal();
});
$("#settings").addEventListener("close", () => {
  if ($("#settings").returnValue !== "save") return;
  settings = { tier: $("#set-tier").value, effort: $("#set-effort").value };
  try { localStorage.setItem("ai-adventure.claude-settings", JSON.stringify(settings)); } catch {}
  if (campaign && ($("#set-names").value !== (campaign.setup.names ?? "auto") || $("#set-difficulty").value !== difficultyOf(campaign.setup))) {
    campaign.setup.names = $("#set-names").value;
    campaign.setup.difficulty = $("#set-difficulty").value;
    renderSheet(campaign.character); // luck points follow the difficulty
    store.saveMeta(campaign).catch(() => {});
  }
});

$("#new-form .names-select").innerHTML = namesOptionsHtml(null);
start();
