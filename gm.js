// The Game Master: talks to Claude through the official Anthropic SDK.
import Anthropic from "./vendor/anthropic-sdk.js";
import { rollDice, applyUpdate, sheetText } from "./rules.js";

export const MODELS = {
  "claude-opus-5-5":   { label: "Claude Opus 5.5: best storytelling ($4 / $20 per million tokens)", input: 4,   output: 20,  cacheRead: 0.20, cacheWrite: 5 },
  "claude-sonnet-5-5": { label: "Claude Sonnet 5.5: good and cheaper ($2 / $10)",                    input: 2,   output: 10,  cacheRead: 0.10, cacheWrite: 2.5 },
  "claude-haiku-5-5":  { label: "Claude Haiku 5.5: very cheap, simpler writing ($0.10 / $0.50)",      input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
};
export const DEFAULT_MODEL = "claude-opus-5-5";

const TOOLS = [
  {
    name: "roll_dice",
    description:
      "Roll dice for the player character or for anyone else in the scene. Use this whenever the outcome of an action is uncertain " +
      "(attacks, damage, skill checks, saving throws, enemy attacks). The app rolls fair dice and returns the result; never invent a roll yourself. " +
      "For a check, give the character's modifier in the notation (e.g. \"1d20+3\") and the difficulty class in dc.",
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: {
        notation: { type: "string", description: "Dice notation such as 1d20+3, 2d6, 1d8-1 or 3d6+1d4+2." },
        reason: { type: "string", description: "Short label shown to the player, e.g. 'Aldric climbs the wall (Athletics)'." },
        dc: { type: "integer", description: "Optional difficulty class or target armour class to beat (meet or beat succeeds)." },
        advantage: { type: "string", enum: ["none", "advantage", "disadvantage"], description: "Roll a d20 twice and keep the higher or lower." },
      },
      required: ["notation", "reason"],
      additionalProperties: false,
    },
  },
  {
    name: "update_character",
    description:
      "Change the player character's sheet. Use it every time the character takes damage or heals, gains or spends gold, " +
      "gains or loses an item, levels up, or learns something worth noting (a quest, a name, a promise). The sheet is the source of truth.",
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: {
        hp_change: { type: "integer", description: "Negative for damage, positive for healing." },
        gold_change: { type: "integer" },
        add_items: { type: "array", items: { type: "string" } },
        remove_items: { type: "array", items: { type: "string" }, description: "Exact item names from the sheet." },
        note: { type: "string", description: "A short note to keep on the sheet, e.g. 'Owes the miller a favour'." },
        level_up: { type: "integer", description: "Number of levels gained (normally 1). Award after major milestones." },
      },
      additionalProperties: false,
    },
  },
];

export function systemPrompt(setup) {
  const dice = setup.style === "dnd"
    ? "This is a classic tabletop-style game. Call for dice rolls whenever an outcome is uncertain or dangerous, using roll_dice with a fair difficulty class (10 easy, 15 moderate, 20 hard). Combat is turn-based: describe enemies, roll their attacks against the character's AC, and apply damage with update_character."
    : "This is a story-first game. Focus on character, atmosphere, dialogue and choices. Use roll_dice only at genuinely dramatic, uncertain moments, perhaps once every few scenes.";
  return `You are the Game Master of a solo role-playing adventure. One player controls one character; you control the world and everyone else in it.

SETTING: ${setup.world}
${setup.extra ? `THE PLAYER ALSO ASKED FOR: ${setup.extra}\n` : ""}
STYLE: ${dice}

HOW TO RUN THE GAME
- Write in the second person and present tense ("You push open the door..."). Usually two to four short paragraphs, then stop at a moment where the player must decide. Do not list numbered options unless the player asks.
- Never decide what the player character says, feels or does beyond what the player wrote. Describe the world's reaction to their action.
- Be a fair referee, not a flatterer. Actions can fail, enemies fight intelligently, choices have consequences, and the character can be hurt or die. Don't rescue the player from bad decisions; do reward clever ones.
- Never make up dice results: always use roll_dice. After a roll, narrate the outcome honestly, success or failure.
- Keep the character sheet accurate with update_character whenever HP, gold, items or level change. Each player message begins with the current sheet in <character_sheet> tags; treat it as the truth.
- Keep people, places and facts consistent. Give non-player characters their own names, goals and voices.
- If the character reaches 0 HP, they are dying or dead: narrate it seriously, and let the player decide whether to continue with a new character.
- Content: write like a good adventure novel for a general audience. Peril, battles and dark themes are fine; keep violence free of gratuitous gore, and include no sexual content. If the player steers somewhere you won't go, redirect within the story.
- Messages in square brackets [like this] are the player speaking to you out of character; answer them briefly out of character, then return to the story.`;
}

function priceOf(model, usage) {
  const p = MODELS[model] ?? MODELS[DEFAULT_MODEL];
  const per = 1_000_000;
  return ((usage.input_tokens ?? 0) * p.input
    + (usage.output_tokens ?? 0) * p.output
    + (usage.cache_read_input_tokens ?? 0) * p.cacheRead
    + (usage.cache_creation_input_tokens ?? 0) * p.cacheWrite) / per;
}

function validRoll(input) {
  return input && typeof input.notation === "string" && typeof input.reason === "string"
    && (input.dc === undefined || Number.isInteger(input.dc))
    && (input.advantage === undefined || ["none", "advantage", "disadvantage"].includes(input.advantage));
}

function validUpdate(input) {
  if (!input || typeof input !== "object") return false;
  const intOk = (v) => v === undefined || Number.isInteger(v);
  const listOk = (v) => v === undefined || (Array.isArray(v) && v.every((x) => typeof x === "string"));
  return intOk(input.hp_change) && intOk(input.gold_change) && intOk(input.level_up)
    && listOk(input.add_items) && listOk(input.remove_items)
    && (input.note === undefined || typeof input.note === "string");
}

export class TurnError extends Error {
  constructor(message, kind) { super(message); this.kind = kind; }
}

/**
 * Plays one turn: sends the player's action, streams the GM's reply,
 * runs any dice or sheet tools, and loops until the GM is done.
 * Nothing is saved here: the caller commits the result only if the turn completes,
 * so a failed or stopped turn leaves the campaign exactly as it was.
 */
export async function playTurn({ campaign, settings, playerText, signal, ui }) {
  const client = new Anthropic({ apiKey: settings.apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });
  const model = settings.model in MODELS ? settings.model : DEFAULT_MODEL;
  const character = structuredClone(campaign.character);
  const messages = [...campaign.messages];
  const events = []; // what to show in the story log: {kind, ...}
  let cost = 0;

  messages.push({
    role: "user",
    content: [
      { type: "text", text: `<character_sheet>\n${sheetText(character)}\n</character_sheet>` },
      { type: "text", text: playerText },
    ],
  });

  for (let step = 0; step < 10; step++) {
    ui.thinking(true);
    let current = null; // the GM text event being streamed into
    const stream = client.beta.messages.stream({
      model,
      max_tokens: 16000,
      system: systemPrompt(campaign.setup),
      tools: TOOLS,
      messages,
      output_config: { effort: settings.effort || "medium" },
      cache_control: { type: "ephemeral" }, // re-sending the whole story is ~10x cheaper when cached
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default", // if the model declines, let the API retry on a fallback model
    }, { signal });

    stream.on("text", (delta) => {
      if (!current) { current = { kind: "gm", text: "" }; events.push(current); ui.thinking(false); }
      current.text += delta;
      ui.gmText(current, delta);
    });

    let message;
    try {
      message = await stream.finalMessage();
    } catch (err) {
      ui.thinking(false);
      if (signal?.aborted) throw new TurnError("Stopped.", "aborted");
      if (err instanceof Anthropic.AuthenticationError) throw new TurnError("Your API key was rejected. Check it in Settings.", "auth");
      if (err instanceof Anthropic.PermissionDeniedError) throw new TurnError("Your API key isn't allowed to use this model.", "auth");
      if (err instanceof Anthropic.RateLimitError) throw new TurnError("Too many requests, or your account is out of credit. Wait a minute and try again.", "rate");
      if (err instanceof Anthropic.APIConnectionError) throw new TurnError("Couldn't reach Anthropic. Check your internet connection.", "network");
      if (err instanceof Anthropic.APIError) throw new TurnError(`The AI service returned an error (${err.status ?? "?"}): ${err.message}`, "api");
      throw new TurnError(`Something went wrong: ${err?.message ?? err}`, "other");
    }
    ui.thinking(false);
    cost += priceOf(model, message.usage);

    if (message.stop_reason === "refusal") {
      throw new TurnError("The AI declined to continue this scene. Try a different action.", "refusal");
    }

    messages.push({ role: "assistant", content: message.content });
    const toolUses = message.content.filter((b) => b.type === "tool_use");

    if (message.stop_reason === "pause_turn") continue;
    if (toolUses.length === 0) break; // the GM has finished
    if (message.stop_reason === "max_tokens") {
      throw new TurnError("The reply was cut off. Try again.", "other");
    }

    const results = [];
    for (const tool of toolUses) {
      if (tool.name === "roll_dice" && validRoll(tool.input)) {
        const r = rollDice(tool.input.notation, tool.input.advantage ?? "none");
        if (!r) {
          results.push({ type: "tool_result", tool_use_id: tool.id, is_error: true, content: `Invalid dice notation: ${tool.input.notation}` });
          continue;
        }
        const dc = tool.input.dc;
        const outcome = dc === undefined ? undefined : r.total >= dc ? "success" : "failure";
        const ev = { kind: "roll", reason: tool.input.reason, ...r, dc, outcome, advantage: tool.input.advantage };
        events.push(ev); ui.event(ev);
        results.push({ type: "tool_result", tool_use_id: tool.id, content: JSON.stringify({ total: r.total, dice: r.dice, dc, outcome }) });
      } else if (tool.name === "update_character" && validUpdate(tool.input)) {
        const changes = applyUpdate(character, tool.input);
        if (changes.length) { const ev = { kind: "change", changes }; events.push(ev); ui.event(ev); }
        ui.sheet(character);
        results.push({ type: "tool_result", tool_use_id: tool.id, content: `Updated. Sheet now:\n${sheetText(character)}` });
      } else {
        results.push({ type: "tool_result", tool_use_id: tool.id, is_error: true, content: "Unknown tool or invalid input. Check the tool's parameters and try again." });
      }
    }
    messages.push({ role: "user", content: results });
  }

  return { messages, character, events, cost };
}
