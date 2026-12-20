// The hero's journal: quests, clues, people met and promises, kept by the Game Master with
// the update_journal tool. It lives on the character record, so it is saved before every turn
// and Undo and Regenerate put it back exactly as they do the rest of the sheet.
// It holds only what the hero knows: the Game Master's secrets stay in the secret outline.

import { applyPlaces } from "./places.js";
import { QUEST_POINTS, questPoints } from "./progress.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const clip = (s, n) => String(s ?? "").trim().replace(/\s+/g, " ").slice(0, n);
const same = (a, b) => clip(a, 400).toLowerCase() === clip(b, 400).toLowerCase();

export const QUEST_STATUS = ["active", "done", "failed"];
export const PROMISE_STATUS = ["open", "kept", "broken"];
const MAX = { quests: 40, clues: 60, people: 80, promises: 40 };
const MAX_OLD_CLUES = 400; // older clues are kept here instead of being lost
const LIMIT = { title: 100, questNote: 400, clue: 300, name: 60, attitude: 40, personNote: 300, promise: 300 };

export function ensureJournal(ch) {
  ch.journal ??= {};
  for (const k of Object.keys(MAX)) ch.journal[k] ??= [];
  ch.journal.oldClues ??= [];
  // Quests finished before milestone points existed count as paid, so they give nothing now.
  for (const q of ch.journal.quests) if (q.points === undefined && q.status !== "active") q.points = QUEST_POINTS[q.status] ?? 0;
  return ch.journal;
}

// Keeps a list within its limit by dropping the oldest finished entries first.
function cap(list, max, finished) {
  while (list.length > max) {
    const i = list.findIndex(finished);
    list.splice(i >= 0 ? i : 0, 1);
  }
}

/** The update_journal tool. Returns the changes, as short lines for the story log.
 *  Milestone points earned by finishing quests are pushed onto awards, as {points, reason}. */
export function applyJournal(ch, input, awards = []) {
  const j = ensureJournal(ch);
  // Check what can be checked before anything changes, so a bad call changes nothing.
  for (const c of Array.isArray(input.clues) ? input.clues : []) {
    if (typeof c !== "string") throw new Error("Each clue must be a plain sentence (a string), not an object. Nothing was recorded; send it again.");
  }
  const changes = input.places === undefined && input.routes === undefined ? [] : applyPlaces(ch, input.places ?? [], input.routes ?? []);
  const arr = (v, field) => {
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v)) throw new Error(`${field} must be a list.`);
    return v;
  };

  for (const q of arr(input.quests, "quests")) {
    const title = clip(q?.title, LIMIT.title);
    if (!title) throw new Error("Each quest needs a title.");
    if (q.status !== undefined && !QUEST_STATUS.includes(q.status)) throw new Error(`A quest's status is one of: ${QUEST_STATUS.join(", ")}.`);
    const old = j.quests.find((x) => same(x.title, title));
    if (old) {
      if (q.status && q.status !== old.status) changes.push(`Quest ${q.status === "done" ? "completed" : q.status === "failed" ? "failed" : "taken up again"}: ${old.title}`);
      else if (q.note) changes.push(`Quest updated: ${old.title}`);
      if (q.status) old.status = q.status;
      if (q.note) old.note = clip(q.note, LIMIT.questNote);
    } else {
      j.quests.push({ title, status: q.status ?? "active", note: clip(q.note, LIMIT.questNote) });
      changes.push(`New quest: ${title}`);
    }
  }
  for (const q of j.quests) {
    const points = questPoints(q);
    if (points) awards.push({ points, reason: `${q.status === "done" ? "completed" : "failed"} ${q.title}` });
  }
  cap(j.quests, MAX.quests, (x) => x.status !== "active");

  for (const c of arr(input.clues, "clues")) {
    const text = clip(c, LIMIT.clue);
    if (!text || j.clues.some((x) => same(x, text)) || j.oldClues.some((x) => same(x, text))) continue;
    j.clues.push(text);
    changes.push(`Clue: ${text}`);
  }
  // The oldest clues move to the archive (shown in the journal, and briefly to the GM) rather than being lost.
  if (j.clues.length > MAX.clues) j.oldClues.push(...j.clues.splice(0, j.clues.length - MAX.clues));
  if (j.oldClues.length > MAX_OLD_CLUES) j.oldClues.splice(0, j.oldClues.length - MAX_OLD_CLUES);

  for (const p of arr(input.people, "people")) {
    const name = clip(p?.name, LIMIT.name);
    if (!name) throw new Error("Each person needs a name.");
    const old = j.people.find((x) => same(x.name, name));
    const attitude = clip(p.attitude, LIMIT.attitude);
    if (old) {
      if (p.met === true && old.met === false) { old.met = true; changes.push(`Met: ${old.name}`); }
      else if (attitude && attitude !== old.attitude) changes.push(`${old.name} is now ${attitude} towards you`);
      else if (p.note) changes.push(`Journal: ${old.name}`);
      if (attitude) old.attitude = attitude;
      if (p.note) old.note = clip(p.note, LIMIT.personNote);
    } else {
      const met = p.met !== false;
      j.people.push({ name, attitude, note: clip(p.note, LIMIT.personNote), ...(met ? {} : { met: false }) });
      changes.push(`${met ? "Met" : "Heard of"}: ${name}`);
    }
  }
  cap(j.people, MAX.people, () => true);

  for (const pr of arr(input.promises, "promises")) {
    const text = clip(pr?.text, LIMIT.promise);
    if (!text) throw new Error("Each promise needs its text.");
    if (pr.status !== undefined && !PROMISE_STATUS.includes(pr.status)) throw new Error(`A promise's status is one of: ${PROMISE_STATUS.join(", ")}.`);
    const old = j.promises.find((x) => same(x.text, text));
    if (old) {
      if (pr.status && pr.status !== old.status) changes.push(`Promise ${pr.status}: ${old.text}`);
      if (pr.status) old.status = pr.status;
    } else {
      j.promises.push({ text, status: pr.status ?? "open" });
      changes.push(`Promise: ${text}`);
    }
  }
  cap(j.promises, MAX.promises, (x) => x.status !== "open");

  if (!changes.length) throw new Error("Nothing new to record: give at least one quest, clue, person, promise or place.");
  return changes;
}

/** The journal for the Game Master, compact: finished quests and kept promises take one line. */
export function journalText(ch) {
  const j = ensureJournal(ch);
  const active = j.quests.filter((q) => q.status === "active");
  const closed = j.quests.filter((q) => q.status !== "active");
  const lines = [
    active.length ? `Quests: ${active.map((q) => `${q.title}${q.note ? ` (${q.note})` : ""}`).join("; ")}` : "",
    closed.length ? `Finished quests: ${closed.map((q) => `${q.title} (${q.status})`).join("; ")}` : "",
    j.oldClues.length ? `Older clues (briefly): ${j.oldClues.slice(-80).map((c) => c.length > 100 ? `${c.slice(0, 99)}…` : c).join("; ")}` : "",
    j.clues.length ? `Clues found: ${j.clues.join("; ")}` : "",
    j.people.length ? `People: ${j.people.map((p) => `${p.name}${p.met === false ? " (only heard of)" : ""}${p.attitude ? ` [${p.attitude}]` : ""}${p.note ? `: ${p.note}` : ""}`).join("; ")}` : "",
    j.promises.length ? `Promises: ${j.promises.map((p) => `${p.text} (${p.status})`).join("; ")}` : "",
  ].filter(Boolean);
  return lines.length ? `JOURNAL (what ${ch.name} knows)\n${lines.join("\n")}` : "";
}

const BADGE = { active: "", done: "✓ done", failed: "✗ failed", open: "", kept: "✓ kept", broken: "✗ broken" };

/** The journal tab's lists: quests, clues, people and promises. */
export function journalHtml(ch) {
  const j = ensureJournal(ch);
  const section = (title, items, empty) => `<h4>${title}</h4>${items.length ? `<ul>${items.join("")}</ul>` : `<p class="empty">${empty}</p>`}`;
  const order = (xs, live) => [...xs.filter(live), ...xs.filter((x) => !live(x))];
  return `
    <h3>Journal</h3>
    ${section("Quests", order(j.quests, (q) => q.status === "active").map((q) =>
      `<li class="${q.status}"><b>${esc(q.title)}</b> ${BADGE[q.status] ? `<small>${BADGE[q.status]}</small>` : ""}${q.note ? `<div class="desc">${esc(q.note)}</div>` : ""}</li>`), "No quests yet.")}
    ${section("Clues", j.clues.map((c) => `<li>${esc(c)}</li>`), "No clues yet.")}
    ${j.oldClues.length ? `<details class="old-clues"><summary>Older clues (${j.oldClues.length})</summary><ul>${j.oldClues.map((c) => `<li>${esc(c)}</li>`).join("")}</ul></details>` : ""}
    ${section("People", j.people.map((p) =>
      `<li><b>${esc(p.name)}</b>${p.met === false ? " <small>(heard of)</small>" : ""}${p.attitude ? ` <small>(${esc(p.attitude)})</small>` : ""}${p.note ? `<div class="desc">${esc(p.note)}</div>` : ""}</li>`), "No one yet.")}
    ${section("Promises and debts", order(j.promises, (p) => p.status === "open").map((p) =>
      `<li class="${p.status}">${esc(p.text)} ${BADGE[p.status] ? `<small>${BADGE[p.status]}</small>` : ""}</li>`), "None yet.")}`;
}

/** "The story so far": the chapters, newest last. */
export function chaptersHtml(chapters = []) {
  return chapters.length
    ? chapters.map((c, i) => `<details><summary>${i + 1}. ${esc(c.title)}</summary><div class="desc">${esc(c.text).replace(/\n+/g, "<br>")}</div></details>`).join("")
    : `<p class="empty">When the story grows long, its oldest part is written up here as chapters, so the Game Master still remembers it.</p>`;
}
