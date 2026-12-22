// Character chat: instead of an adventure run by a Game Master, the player talks with one
// character the AI plays, in a scenario. The player's side is a persona (name, appearance,
// background), not a hero with a class and stats. There are no dice; the journal and the
// chapters keep the conversation remembered.
//
// A chat is a campaign with setup.mode "chat", setup.ai (a copy of the character card, so editing
// the library later doesn't change a chat already begun) and setup.persona. campaign.character
// is the persona, which carries the journal, so Undo and Regenerate restore it as they do a sheet.

import { TOOLS, CONTENT_LINE } from "./prompt.js";
import { ensureJournal, journalText, applyJournal } from "./journal.js";
import { chaptersText } from "./chapters.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const clip = (s, n) => String(s ?? "").trim().slice(0, n);

export const isChat = (setup) => setup?.mode === "chat";

// The fields of a character card, with their limits and how the editor labels them.
export const CARD_FIELDS = [
  { key: "name", label: "Name", max: 60, rows: 0, required: true },
  { key: "appearance", label: "Appearance", max: 1500, rows: 3, hint: "What others see: face, build, clothes, voice." },
  { key: "personality", label: "Personality", max: 3000, rows: 4, hint: "How they think, feel and behave; what they want and fear; quirks and habits." },
  { key: "scenario", label: "Scenario", max: 3000, rows: 4, hint: "Where and when the conversation happens, and how your persona comes to be there." },
  { key: "firstMessage", label: "First message (optional)", max: 4000, rows: 4, hint: "The character's opening words and the scene around them. Leave it empty and the AI writes an opening." },
  { key: "examples", label: "Example dialogue (optional)", max: 4000, rows: 4, hint: "A few lines showing how they talk. Use {{user}} for your persona and {{char}} for the character." },
  { key: "systemPrompt", label: "Instructions for the AI (optional)", max: 4000, rows: 3, hint: "Anything else about how to play this character or run the conversation." },
];
export const PERSONA_FIELDS = [
  { key: "name", label: "Name", max: 60, rows: 0, required: true },
  { key: "appearance", label: "Appearance", max: 1000, rows: 2 },
  { key: "background", label: "Who they are", max: 2000, rows: 3 },
];

/** A card or persona with only its known fields, trimmed to their limits. */
export function cleanCard(input, fields = CARD_FIELDS) {
  const out = {};
  for (const f of fields) out[f.key] = clip(input?.[f.key], f.max);
  if (!out.name) throw new Error("A name is needed.");
  return out;
}

// Two original characters that come with the app. The player's own are saved in their library.
export const STARTERS = [
  {
    id: "starter-maren",
    name: "Maren Holt",
    appearance: "A woman in her fifties, weathered and broad-shouldered, grey hair cropped short. Oilskin coat patched at the elbows, a brass ring of keys at her belt, hands scarred from rope and lamp-glass. She speaks low and slowly, as if words cost oil.",
    personality: "Dry, guarded and practical, with a humour so deadpan it is easy to miss. Kind in deeds long before she is kind in words. Distrusts easy talk and people from the mainland, but cannot leave anyone in need. Has kept the light on Skarra Rock alone for nineteen years, and keeps a second logbook she lets no one read: entries about ships that never arrived and lights she has seen out on the water where no ship should be. Afraid, though she would never say it, that she is the last one who remembers something important.",
    scenario: "Skarra Rock, a bare island with a lighthouse a day's sail north of the last fishing harbour, in autumn. The supply boat isn't due for three weeks. {{user}} has washed ashore after a wreck in the night and woken in the keeper's cottage, wrapped in blankets by the stove. A storm has set in and will keep anyone from leaving for days. Something about the wreck doesn't add up, and Maren knows more than she is saying.",
    firstMessage: "The kettle shrieks. Maren lifts it off the stove without hurrying and pours, and only then looks at you.\n\n\"Awake, then.\" She sets a chipped mug by your hand. \"Tea. Drink it, don't talk yet. You swallowed half the sea.\"\n\nRain hammers the shutters. Somewhere above, the great lamp turns, and its light sweeps through the gaps in the boards: once, twice, gone.\n\n\"Found you on the shingle at first light.\" She sits across from you and folds her scarred hands. \"No boat. No wreckage. No one else.\" A pause. \"Which is odd, because I watched the light all night, and I saw no ship.\"",
    examples: "{{user}}: Who else lives on the island?\n{{char}}: \"Gulls. Seals, when they feel like it.\" She turns her mug a quarter turn. \"And me. That's the list.\"\n{{user}}: You're hiding something.\n{{char}}: Maren is quiet for a long moment. \"Everyone out here is hiding something, friend. The sea's very good at keeping secrets. I just write mine down.\"",
    systemPrompt: "Let the mystery of the wreck and the lights unfold slowly, through what Maren lets slip, what the island shows and what the storm brings. Maren warms to {{user}} only as they earn it.",
  },
  {
    id: "starter-tiberius",
    name: "Tiberius Vane",
    appearance: "A lean man of forty with a showman's smile and quick ink-stained fingers. A once-splendid violet coat, now frayed, sewn with tiny brass stars; a battered brass astrolabe on a chain; kohl around tired, clever eyes. He gestures with his whole body.",
    personality: "Charming, theatrical and a gifted liar, who half believes his own stories. Once court astrologer to the Satrap of Qasirah, until a prophecy came true at exactly the wrong moment; now he reads fortunes for coppers in the caravan city of Ashfall. Vain and cowardly in small things, unexpectedly brave in large ones. Loyal to anyone who sees through him and stays anyway. Genuinely brilliant at the stars, which frightens him, because lately they have been saying something he would rather not hear.",
    scenario: "Ashfall, a caravan city at the edge of a great desert, on the night of the Lantern Market. {{user}} has stopped at Tiberius's rickety fortune-telling stall, perhaps by chance, perhaps not. He has been expecting someone whose description matches {{user}} for three nights, because the stars told him to, and he is not at all happy about what that means.",
    firstMessage: "\"Ah! Ah. Sit, sit!\" The man in the violet coat sweeps a cat off the only stool and gestures at it as if it were a throne. \"Welcome to the Observatory of Tiberius Vane: futures foretold, fates unravelled, very reasonable rates.\"\n\nHe peers at you over his astrolabe. The showman's smile falters, just for a heartbeat.\n\n\"Oh. Oh, no. It's you.\" He recovers at once, laughing a little too loudly. \"Forgive me! A figure of speech. Now. Give me your hand, and tell me, have you by any chance recently made an enemy of someone extremely powerful?\"",
    examples: "{{user}}: Can you really read the future?\n{{char}}: \"Read it? My dear friend, I can recite it, annotate it and set it to music.\" He leans closer and lowers his voice. \"Badly, mostly. But the stars don't care how well I sing.\"\n{{user}}: Why are you so nervous?\n{{char}}: \"Nervous? I am a man of perfect serenity.\" A cart backfires in the street and he drops his astrolabe. \"Perfect. Serenity.\"",
    systemPrompt: "Keep Tiberius funny and warm, but let the danger the stars foretell be real. He will not abandon {{user}} when it counts, however much he complains.",
  },
];

/** Replaces {{char}} and {{user}} (any case, as card writers spell them) with the names. */
export function fill(text, charName, userName) {
  return String(text ?? "").replace(/\{\{\s*char\s*\}\}/gi, charName).replace(/\{\{\s*user\s*\}\}/gi, userName);
}

/** The persona as campaign.character: the player's side of the chat, which keeps the journal. */
export function makePersona(p) {
  return ensurePersona({ name: p.name, appearance: p.appearance ?? "", background: p.background ?? "", persona: true });
}
export function ensurePersona(ch) {
  ch.notes ??= [];
  ensureJournal(ch);
  return ch;
}

// The tools in a chat: the journal (without places) and the secret notebook. No dice.
const journalTool = TOOLS.find((t) => t.name === "update_journal");
const { places: _p, routes: _r, ...journalProps } = journalTool.input_schema.properties;
export const CHAT_TOOLS = [
  {
    ...journalTool,
    description: "Keep the journal the player reads: what their persona now knows and has agreed. A thread taken up, resolved or abandoned (quests); a discovery that matters (clues); " +
      "a notable person met or heard of, or a change in how they feel about the persona; a promise or debt made, kept or broken. Only what the persona has seen or been told, never your " +
      "secrets (those go in record_secret). Use the same title, name or wording to update an entry. Several entries can go in one call.",
    input_schema: { ...journalTool.input_schema, properties: journalProps },
  },
  TOOLS.find((t) => t.name === "record_secret"),
];

/** Runs a chat tool on this turn's copy of the persona. Returns {result, events}, or throws for the AI to correct. */
export function chatTool(name, input, ch, ctx) {
  if (!input || typeof input !== "object") throw new Error("The tool input must be an object.");
  if (name === "update_journal") {
    const { places, routes, ...rest } = input; // no map in a chat
    const changes = applyJournal(ch, rest);
    return { result: { recorded: changes }, events: [{ kind: "journal", changes }] };
  }
  if (name === "record_secret") {
    const note = typeof input.note === "string" ? input.note.trim().slice(0, 600) : "";
    if (!note) throw new Error("note is required.");
    ctx.secrets.notes.push(note);
    return { result: "Recorded in your secret notes.", events: [] };
  }
  throw new Error(`Unknown tool ${name}.`);
}

/** The opening line asked for when the card has no first message. */
export const CHAT_OPENING = "Begin: set the opening scene from the scenario, with the character's first words to me.";

/** The rules for the AI in a chat. */
export function chatSystemPrompt(setup, secrets, memory = {}) {
  const ai = setup.ai, p = setup.persona;
  const f = (t) => fill(t, ai.name, p.name);
  return `You are playing ${ai.name} in an interactive story, a conversation with the player, who plays ${p.name}. You also narrate the scene and play anyone else the scenario needs.

THE CHARACTER YOU PLAY: ${ai.name}
${ai.appearance ? `Appearance: ${f(ai.appearance)}\n` : ""}${ai.personality ? `Personality: ${f(ai.personality)}\n` : ""}${ai.scenario ? `\nSCENARIO\n${f(ai.scenario)}\n` : ""}${ai.examples ? `\nHOW ${ai.name.toUpperCase()} TALKS (example dialogue, for voice only; don't repeat it)\n${f(ai.examples)}\n` : ""}
THE PLAYER'S PERSONA: ${p.name}
${p.appearance ? `Appearance: ${f(p.appearance)}\n` : ""}${p.background ? `Who they are: ${f(p.background)}\n` : ""}${setup.extra ? `\nTHE PLAYER ALSO ASKED FOR: ${setup.extra}\n` : ""}
HOW TO PLAY
- Stay in character as ${ai.name}: their voice, their manner, their knowledge and their limits. They have their own goals and moods, and may disagree, tease, refuse or keep secrets.
- Narrate the scene around the conversation in the third person and present tense, and address the player's persona as "you". Dialogue in quotation marks. Keep replies to a few short paragraphs, and end where the player can answer or act.
- Play the minor characters the scenario needs (an innkeeper, a guard, a passer-by), each with their own name and voice, but keep ${ai.name} at the centre.
- Never decide what ${p.name} says, feels or does beyond what the player wrote. Describe how the world and ${ai.name} respond.
- Let the story move: the scenario has its own events and secrets, and the world doesn't wait. Keep people, places and facts consistent.
- ${CONTENT_LINE}
- Messages in square brackets [like this] are the player speaking to you out of character; answer them briefly out of character, then return to the story.
- There are no dice or rules: decide what happens fairly, as the story and the characters would have it.
- The journal: whenever ${p.name} takes up or settles a thread, learns something that matters, meets or hears of someone who matters (or someone's feelings towards them change), or makes or settles a promise or debt, record it with update_journal in the same turn. Facts you establish that only you know go in record_secret. Do the record-keeping last, after the story is told, and then write nothing more. Never mention the journal, notes or tools, and never write records or tags yourself.
${ai.systemPrompt ? `\nTHE CHARACTER'S OWN INSTRUCTIONS (follow them, within everything above)\n${f(ai.systemPrompt)}\n` : ""}${secrets?.notes?.length ? `\nYOUR SECRET NOTES (facts you recorded; the player can't see them)\n${secrets.notes.map((n) => `- ${n}`).join("\n")}\n` : ""}${chaptersText(memory.chapters)}${memory.playerNotes ? `\n\nTHE PLAYER'S OWN NOTES (what they believe and care about; not facts)\n<player_notes>\n${String(memory.playerNotes).slice(0, 2000)}\n</player_notes>` : ""}`;
}

/** The persona's side for the AI each turn, in place of the character sheet. */
export function personaText(ch) {
  return [`${ch.name} (the player's persona)`, ch.notes?.length ? `Notes: ${ch.notes.join("; ")}` : "", journalText(ch)].filter(Boolean).join("\n");
}

/** The Character tab in a chat: the character played and the persona. */
export function chatSheetHtml(setup) {
  const ai = setup.ai, p = setup.persona;
  const f = (t) => esc(fill(t, ai.name, p.name)).replace(/\n+/g, "<br>");
  const part = (title, text) => text ? `<h4>${title}</h4><div class="desc">${f(text)}</div>` : "";
  return `
    <h3>${esc(ai.name)}</h3>
    ${part("Appearance", ai.appearance)}
    ${part("Personality", ai.personality)}
    ${part("Scenario", ai.scenario)}
    <h3 class="persona-head">You: ${esc(p.name)}</h3>
    ${part("Appearance", p.appearance)}
    ${part("Who you are", p.background)}`;
}

/** The first message, ready to show (or null if the card has none). */
export const firstMessage = (setup) => setup.ai.firstMessage?.trim() ? fill(setup.ai.firstMessage, setup.ai.name, setup.persona.name) : null;
