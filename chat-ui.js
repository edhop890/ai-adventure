// The new-adventure form's chat side: choosing or writing the character the AI plays, and
// choosing, writing or reusing the player's persona. Characters and personas the player saves
// are kept in their library (store.listLib / saveLib / removeLib); the starters come with the app.
import { STARTERS, CARD_FIELDS, PERSONA_FIELDS, cleanCard, fill } from "./chat.js";

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const short = (s, n = 140) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

const fieldHtml = (f, prefix, value = "") => f.rows
  ? `<label>${esc(f.label)}${f.hint ? ` <small class="hint">${esc(f.hint)}</small>` : ""}<textarea name="${prefix}${f.key}" rows="${f.rows}" maxlength="${f.max}">${esc(value)}</textarea></label>`
  : `<label>${esc(f.label)}<input name="${prefix}${f.key}" maxlength="${f.max}" value="${esc(value)}"${f.required ? " required" : ""}></label>`;

/**
 * Sets up the chat part of the form. getStore: () => the save store. ask: a yes/no confirm.
 * Returns {refresh, read}: refresh() reloads the lists; read() returns the choices for a new chat
 * ({ai, persona, savePersona, extra}) or throws with a message for the player.
 */
export function setupChatForm({ getStore, ask }) {
  let cards = [], personas = [];
  let editing = null; // the card being edited: null for a new one

  async function refresh(selectId) {
    const store = getStore();
    const mine = await store.listLib("characters").catch(() => []);
    personas = await store.listLib("personas").catch(() => []);
    cards = [...mine.sort((a, b) => a.name.localeCompare(b.name)), ...STARTERS.filter((s) => !mine.some((m) => m.id === s.id))];
    const current = selectId ?? document.querySelector("input[name=card]:checked")?.value ?? cards[0]?.id;
    $("#card-list").innerHTML = cards.map((c) => `
      <label class="card-option">
        <input type="radio" name="card" value="${esc(c.id)}"${c.id === current ? " checked" : ""}>
        <span class="grow"><b>${esc(c.name)}</b>${c.id.startsWith("starter-") && !c.mine ? " <small>(comes with the game)</small>" : ""}
          <small>${esc(short(fill(c.scenario || c.personality, c.name, "you")))}</small></span>
        <button type="button" data-edit="${esc(c.id)}">Edit</button>
      </label>`).join("");
    if (!document.querySelector("input[name=card]:checked")) document.querySelector("input[name=card]")?.click();
    const p = $("#persona-select").value;
    $("#persona-select").innerHTML = `<option value="">A new persona</option>` + personas.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join("");
    $("#persona-select").value = personas.some((x) => x.id === p) ? p : (personas[0]?.id ?? "");
    showPersona();
  }

  function showPersona() {
    const p = personas.find((x) => x.id === $("#persona-select").value);
    $("#persona-fields").innerHTML = PERSONA_FIELDS.map((f) => fieldHtml(f, "persona_", p?.[f.key] ?? "")).join("");
    $("#persona-save").nextSibling.textContent = p ? " Save changes to this persona" : " Save this persona for future chats";
    $("#btn-delete-persona").hidden = !p;
  }
  $("#persona-select").addEventListener("change", showPersona);
  $("#btn-delete-persona").addEventListener("click", async () => {
    const p = personas.find((x) => x.id === $("#persona-select").value);
    if (!p || !(await ask(`Delete the saved persona "${p.name}"? Chats already begun keep it.`))) return;
    await getStore().removeLib("personas", p.id);
    $("#persona-select").value = "";
    await refresh();
  });

  // The character editor. Starters can be edited too: saving keeps your version in your library.
  function openEditor(card) {
    editing = card;
    $("#card-title").textContent = card ? `Edit ${card.name}` : "New character";
    $("#card-fields").innerHTML = CARD_FIELDS.map((f) => fieldHtml(f, "card_", card?.[f.key] ?? "")).join("");
    $("#btn-card-delete").hidden = !card || card.id.startsWith("starter-") && !card.mine;
    $("#btn-card-delete").textContent = card?.id.startsWith("starter-") ? "Restore the original" : "Delete";
    $("#card-dialog").returnValue = "";
    $("#card-dialog").showModal();
  }
  $("#btn-new-card").addEventListener("click", () => openEditor(null));
  $("#card-list").addEventListener("click", (e) => {
    const b = e.target.closest("[data-edit]");
    if (!b) return;
    e.preventDefault();
    openEditor(cards.find((c) => c.id === b.dataset.edit));
  });
  $("#card-form").addEventListener("submit", async (e) => {
    if (e.submitter?.value !== "save") return;
    const f = new FormData($("#card-form"));
    let card;
    try { card = cleanCard(Object.fromEntries(CARD_FIELDS.map((x) => [x.key, f.get(`card_${x.key}`)]))); }
    catch (err) { e.preventDefault(); $("#card-form [name=card_name]").focus(); return; }
    card.id = editing?.id ?? crypto.randomUUID();
    card.mine = true;
    card.updated = Date.now();
    try { await getStore().saveLib("characters", card); }
    catch { e.preventDefault(); alert("The character couldn't be saved just now."); return; }
    await refresh(card.id);
  });
  $("#btn-card-delete").addEventListener("click", async () => {
    if (!editing) return;
    const starter = editing.id.startsWith("starter-");
    if (!(await ask(starter ? `Put ${editing.name} back as they came with the game? Your changes are lost.` : `Delete ${editing.name}? Chats already begun keep them.`, starter ? "Restore" : "Delete"))) return;
    await getStore().removeLib("characters", editing.id);
    $("#card-dialog").close();
    await refresh();
  });

  function read() {
    const f = new FormData($("#new-form"));
    const card = cards.find((c) => c.id === f.get("card"));
    if (!card) throw new Error("Choose a character, or make a new one.");
    let persona;
    try { persona = cleanCard(Object.fromEntries(PERSONA_FIELDS.map((x) => [x.key, f.get(`persona_${x.key}`)])), PERSONA_FIELDS); }
    catch { throw new Error("Give your persona a name."); }
    persona.id = $("#persona-select").value || crypto.randomUUID();
    const { mine: _m, updated: _u, ...ai } = card;
    return { ai, persona, savePersona: $("#persona-save").checked, extra: String(f.get("chatExtra") ?? "").trim().slice(0, 1000) };
  }

  return { refresh, read };
}
