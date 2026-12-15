// The Game Master: talks to Claude through the official Anthropic SDK.
import Anthropic from "./vendor/anthropic-sdk.js";
import { rollDice, applyUpdate, sheetText } from "./rules.js";
import { TOOLS, systemPrompt, validRoll, validUpdate } from "./prompt.js";

export const MODELS = {
  "claude-opus-5-5":   { label: "Claude Opus 5.5: best storytelling ($4 / $20 per million tokens)", input: 4,   output: 20,  cacheRead: 0.20, cacheWrite: 5 },
  "claude-sonnet-5-5": { label: "Claude Sonnet 5.5: good and cheaper ($2 / $10)",                    input: 2,   output: 10,  cacheRead: 0.10, cacheWrite: 2.5 },
  "claude-haiku-5-5":  { label: "Claude Haiku 5.5: very cheap, simpler writing ($0.10 / $0.50)",      input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
};
export const DEFAULT_MODEL = "claude-opus-5-5";

function priceOf(model, usage) {
  const p = MODELS[model] ?? MODELS[DEFAULT_MODEL];
  const per = 1_000_000;
  return ((usage.input_tokens ?? 0) * p.input
    + (usage.output_tokens ?? 0) * p.output
    + (usage.cache_read_input_tokens ?? 0) * p.cacheRead
    + (usage.cache_creation_input_tokens ?? 0) * p.cacheWrite) / per;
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
