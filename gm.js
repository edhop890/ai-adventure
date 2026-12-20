// The Game Master: talks to Claude through the official Anthropic SDK.
import Anthropic from "./vendor/anthropic-sdk.js";
import { sheetText, ensureCharacter, difficultyOf } from "./rules.js";
import { TOOLS, systemPrompt, outlinePrompt } from "./prompt.js";
import { executeTool } from "./engine.js";
import { freshNamesText } from "./names.js";
import { TurnError } from "./turn-error.js";
import { chaptersEnd, memoryOf } from "./chapters.js";
import * as openRouter from "./openrouter.js";

export { TurnError };

/** Whether Settings has what the chosen service needs. */
export const isReady = (s) => s.provider === "openrouter" ? !!(s.orKey && s.orModel) : !!s.apiKey;

// Tool inputs stream as they're written; engine.js validates every input before acting on it.
const API_TOOLS = TOOLS.map((t) => ({ ...t, eager_input_streaming: true }));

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

/**
 * Plays one turn: sends the player's action, streams the GM's reply,
 * runs any dice or sheet tools, and loops until the GM is done.
 * Nothing is saved here: the caller commits the result only if the turn completes,
 * so a failed or stopped turn leaves the campaign exactly as it was.
 */
export async function playTurn(args) {
  return (args.settings.provider === "openrouter" ? openRouter.playTurn : playTurnAnthropic)(args);
}

async function playTurnAnthropic({ campaign, settings, playerText, signal, ui }) {
  const client = new Anthropic({ apiKey: settings.apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });
  const model = settings.model in MODELS ? settings.model : DEFAULT_MODEL;
  const character = ensureCharacter(structuredClone(campaign.character), campaign.setup);
  const secrets = structuredClone(campaign.secrets ?? { outline: "", notes: [] }); // record_secret adds to this copy
  const once = {}; // what has happened this turn, for rules that apply once a turn
  const start = chaptersEnd(campaign); // older turns are sent as chapters instead (chapters.js)
  const messages = campaign.messages.slice(start); // saved story, Anthropic format
  const events = []; // what to show in the story log: {kind, ...}
  let cost = 0;

  const names = freshNamesText(campaign.setup); // a few new names, drawn at random in the world's style
  messages.push({
    role: "user",
    content: [
      { type: "text", text: `<character_sheet>\n${sheetText(character)}\n</character_sheet>` },
      ...(names ? [{ type: "text", text: names }] : []),
      { type: "text", text: playerText },
    ],
  });
  character.news = []; // the player's level-up choices went to the Game Master once, in the sheet above

  for (let step = 0; step < 10; step++) {
    ui.thinking(true);
    let current = null; // the GM text event being streamed into
    const stream = client.beta.messages.stream({
      model,
      max_tokens: 16000,
      system: systemPrompt(campaign.setup, secrets, memoryOf(campaign)),
      tools: API_TOOLS,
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
      throw friendlyError(err, signal);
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
      try {
        const { result, events: evs } = executeTool(tool.name, tool.input, character, { secrets, difficulty: difficultyOf(campaign.setup), turn: once });
        for (const ev of evs) { events.push(ev); ui.event(ev); }
        ui.sheet(character);
        results.push({ type: "tool_result", tool_use_id: tool.id, content: typeof result === "string" ? result : JSON.stringify(result) });
      } catch (err) {
        results.push({ type: "tool_result", tool_use_id: tool.id, is_error: true, content: String(err?.message ?? err) });
      }
    }
    messages.push({ role: "user", content: results });
  }

  return { messages: [...campaign.messages.slice(0, start), ...messages], character, secrets, events, cost };
}

function friendlyError(err, signal) {
  if (signal?.aborted) return new TurnError("Stopped.", "aborted");
  if (err instanceof Anthropic.AuthenticationError) return new TurnError("Your API key was rejected. Check it in Settings.", "auth");
  if (err instanceof Anthropic.PermissionDeniedError) return new TurnError("Your API key isn't allowed to use this model.", "auth");
  if (err instanceof Anthropic.RateLimitError) return new TurnError("Too many requests, or your account is out of credit. Wait a minute and try again.", "rate");
  if (err instanceof Anthropic.APIConnectionError) return new TurnError("Couldn't reach Anthropic. Check your internet connection.", "network");
  if (err instanceof Anthropic.APIError) return new TurnError(`The AI service returned an error (${err.status ?? "?"}): ${err.message}`, "api");
  return new TurnError(`Something went wrong: ${err?.message ?? err}`, "other");
}

/**
 * Asks the Game Master to write the adventure's hidden outline, for a new adventure
 * or (given the story so far) to fit an adventure already under way.
 */
export async function writeOutline(args) {
  return (args.settings.provider === "openrouter" ? openRouter.writeOutline : writeOutlineAnthropic)(args);
}

/** Asks for a piece of writing with no tools (a chapter of the chronicle). Returns {text, cost}. */
export async function writeText({ settings, prompt, signal }) {
  return (settings.provider === "openrouter" ? openRouter.writeText : writeTextAnthropic)({ settings, prompt, signal });
}

async function writeTextAnthropic({ settings, prompt, signal }) {
  const client = new Anthropic({ apiKey: settings.apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });
  const model = settings.model in MODELS ? settings.model : DEFAULT_MODEL;
  let message;
  try {
    message = await client.beta.messages.stream({
      model, max_tokens: 4000,
      messages: [{ role: "user", content: prompt }],
      output_config: { effort: "low" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    }, { signal }).finalMessage();
  } catch (err) {
    throw friendlyError(err, signal);
  }
  const text = message.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
  if (message.stop_reason === "refusal" || !text) throw new TurnError("The AI didn't write the chapter.", "other");
  return { text, cost: priceOf(model, message.usage) };
}

async function writeOutlineAnthropic({ campaign, settings, storySoFar, signal }) {
  const client = new Anthropic({ apiKey: settings.apiKey, dangerouslyAllowBrowser: true, maxRetries: 2 });
  const model = settings.model in MODELS ? settings.model : DEFAULT_MODEL;
  let message;
  try {
    const stream = client.beta.messages.stream({
      model,
      max_tokens: 16000,
      messages: [{ role: "user", content: outlinePrompt(campaign.setup, campaign.character, storySoFar, storySoFar ? campaign.secrets : null) }],
      output_config: { effort: settings.effort || "medium" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    }, { signal });
    message = await stream.finalMessage();
  } catch (err) {
    throw friendlyError(err, signal);
  }
  const cost = priceOf(model, message.usage);
  if (message.stop_reason === "refusal") throw new TurnError("The AI declined to write the outline.", "refusal");
  const text = message.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
  if (!text) throw new TurnError("The AI returned an empty outline.", "other");
  return { outline: text, cost };
}
