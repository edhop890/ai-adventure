// The Game Master through OpenRouter (openrouter.ai): one key for many AI models.
// OpenRouter speaks the OpenAI-style "chat completions" format, so this file translates.
// The story is always saved in Anthropic's format, so an adventure can switch between
// Anthropic and OpenRouter (or between models) at any time.
import { sheetText, ensureCharacter, difficultyOf } from "./rules.js";
import { TOOLS, systemPrompt, outlinePrompt } from "./prompt.js";
import { executeTool } from "./engine.js";
import { freshNamesText } from "./names.js";
import { TurnError } from "./turn-error.js";
import { chaptersEnd, memoryOf } from "./chapters.js";

const API = "https://openrouter.ai/api/v1";
const OR_TOOLS = TOOLS.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } }));

// ---------- the model list (public; no key needed) ----------
const MODELS_CACHE = "ai-adventure.openrouter-models";
let modelsPromise = null;

/** Models that can use tools (the game's dice need them), newest first. */
export function fetchModels() {
  modelsPromise ??= (async () => {
    try {
      const cached = JSON.parse(localStorage.getItem(MODELS_CACHE));
      if (cached && Date.now() - cached.at < 24 * 3600_000 && cached.models?.length) return cached.models;
    } catch {}
    const res = await fetch(`${API}/models`);
    if (!res.ok) throw new Error(`OpenRouter's model list didn't load (${res.status}).`);
    const { data } = await res.json();
    const models = (data ?? [])
      .filter((m) => m?.id && (m.supported_parameters ?? []).includes("tools"))
      .map((m) => ({
        id: m.id,
        name: m.name ?? m.id,
        created: m.created ?? 0,
        context: m.context_length ?? 0,
        input: Number(m.pricing?.prompt ?? NaN) * 1e6,      // $ per million tokens
        output: Number(m.pricing?.completion ?? NaN) * 1e6,
        reasoning: (m.supported_parameters ?? []).includes("reasoning"),
      }))
      .sort((a, b) => b.created - a.created);
    try { localStorage.setItem(MODELS_CACHE, JSON.stringify({ at: Date.now(), models })); } catch {}
    return models;
  })();
  modelsPromise.catch(() => { modelsPromise = null; }); // let a later attempt try again
  return modelsPromise;
}

async function modelInfo(id) {
  try { return (await fetchModels()).find((m) => m.id === id) ?? null; } catch { return null; }
}

export function priceLabel(m) {
  if (!Number.isFinite(m.input) || !Number.isFinite(m.output)) return "price unknown";
  if (m.input === 0 && m.output === 0) return "free";
  const f = (x) => (x >= 1 ? x.toFixed(2) : x.toPrecision(2)).replace(/\.?0+$/, "");
  return `$${f(m.input)} / $${f(m.output)} per million tokens`;
}

// ---------- translating the saved story ----------
const safeId = (id) => String(id ?? "").replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64) || `call_${crypto.randomUUID().slice(0, 12)}`;
const textOf = (content) => typeof content === "string" ? content
  : (content ?? []).filter((b) => b.type === "text").map((b) => b.text).join("\n\n");

/** Anthropic-format messages → OpenAI-format messages. Hidden "thinking" is left out. */
export function toOpenAI(messages) {
  const out = [];
  for (const m of messages) {
    if (m.role === "assistant") {
      const blocks = typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content;
      const calls = blocks.filter((b) => b.type === "tool_use").map((b) => ({
        id: safeId(b.id), type: "function", function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) },
      }));
      const msg = { role: "assistant", content: textOf(blocks) };
      if (calls.length) msg.tool_calls = calls;
      out.push(msg);
    } else if (typeof m.content === "string") {
      out.push({ role: "user", content: m.content });
    } else {
      for (const b of m.content.filter((x) => x.type === "tool_result")) {
        const text = textOf(b.content);
        out.push({ role: "tool", tool_call_id: safeId(b.tool_use_id), content: b.is_error ? `Error: ${text}` : text });
      }
      const texts = m.content.filter((x) => x.type === "text").map((b) => ({ type: "text", text: b.text }));
      if (texts.length) out.push({ role: "user", content: texts });
    }
  }
  return out;
}

// Claude models on OpenRouter re-read a cached story for about a tenth of the price,
// but only when asked: mark the system prompt and the latest player message.
function addCacheMarks(model, system, messages) {
  if (!model.startsWith("anthropic/")) return [{ role: "system", content: system }, ...messages];
  const mark = { type: "ephemeral" };
  const marked = messages.map((m) => m);
  for (let i = marked.length - 1; i >= 0; i--) {
    if (marked[i].role !== "user") continue;
    const parts = typeof marked[i].content === "string" ? [{ type: "text", text: marked[i].content }] : marked[i].content;
    marked[i] = { ...marked[i], content: parts.map((p, j) => j === parts.length - 1 ? { ...p, cache_control: mark } : p) };
    break;
  }
  return [{ role: "system", content: [{ type: "text", text: system, cache_control: mark }] }, ...marked];
}

// ---------- one streamed request ----------
function friendlyError(status, body) {
  const msg = body?.error?.message ?? (typeof body === "string" ? body : "");
  const detail = msg ? `: ${msg}` : "";
  if (status === 401) return new TurnError("OpenRouter rejected your API key. Check it in Settings.", "auth");
  if (status === 402) return new TurnError("Your OpenRouter account is out of credit. Add some at openrouter.ai.", "rate");
  if (status === 403) return new TurnError(`The model's provider flagged this request${detail}`, "refusal");
  if (status === 429) return new TurnError("Too many requests for this model right now. Wait a minute, or choose another model.", "rate");
  if ((status === 400 || status === 404) && /tool/i.test(msg)) {
    return new TurnError("This model can't use the game's dice tools. Choose another model in Settings.", "api");
  }
  if (status === 404) return new TurnError(`OpenRouter doesn't know that model, or it's unavailable${detail}. Choose another in Settings.`, "api");
  return new TurnError(`OpenRouter returned an error (${status ?? "?"})${detail}`, "api");
}

async function post(body, apiKey, signal) {
  const headers = { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json", "X-Title": "AI Adventure" };
  if (/^https?:/.test(location.origin)) headers["HTTP-Referer"] = location.origin;
  for (let attempt = 0; ; attempt++) {
    let res;
    try {
      res = await fetch(`${API}/chat/completions`, { method: "POST", headers, body: JSON.stringify(body), signal });
    } catch (err) {
      if (signal?.aborted) throw new TurnError("Stopped.", "aborted");
      if (attempt < 2) { await sleep(1000 * 2 ** attempt, signal); continue; }
      throw new TurnError("Couldn't reach OpenRouter. Check your internet connection.", "network");
    }
    if (res.ok) return res;
    if ((res.status === 429 || res.status >= 500) && attempt < 2) { await sleep(1500 * 2 ** attempt, signal); continue; }
    let err;
    try { err = await res.json(); } catch { err = null; }
    throw friendlyError(res.status, err);
  }
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(t); reject(new TurnError("Stopped.", "aborted")); }, { once: true });
  });
}

// Pieces of hidden reasoning arrive in fragments; join fragments that share an index.
function mergeReasoning(list, pieces) {
  for (const p of pieces ?? []) {
    const at = p.index != null ? list.findIndex((x) => x.index === p.index && x.type === p.type) : -1;
    if (at < 0) { list.push({ ...p }); continue; }
    const cur = list[at];
    for (const [k, v] of Object.entries(p)) {
      if ((k === "text" || k === "summary") && typeof v === "string") cur[k] = (cur[k] ?? "") + v;
      else if (v != null) cur[k] = v;
    }
  }
}

/**
 * Sends one request and streams the reply.
 * Returns {text, toolCalls: [{id, name, arguments}], finish, reasoning, usage}.
 */
async function streamOnce(body, apiKey, signal, onText) {
  const res = await post(body, apiKey, signal);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const result = { text: "", toolCalls: [], finish: null, reasoning: [], usage: null };
  let buffer = "";
  const handle = (line) => {
    if (!line.startsWith("data:")) return; // blank lines, ": OPENROUTER PROCESSING" comments
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") return;
    let obj;
    try { obj = JSON.parse(data); } catch { return; }
    if (obj.error) throw friendlyError(obj.error.code, obj);
    if (obj.usage) result.usage = obj.usage;
    const choice = obj.choices?.[0];
    if (!choice) return;
    if (choice.error) throw friendlyError(choice.error.code, choice);
    const d = choice.delta ?? {};
    if (d.content) { result.text += d.content; onText?.(d.content); }
    for (const tc of d.tool_calls ?? []) {
      const i = tc.index ?? result.toolCalls.length;
      const slot = result.toolCalls[i] ??= { id: "", name: "", arguments: "" };
      if (tc.id) slot.id = tc.id;
      if (tc.function?.name) slot.name += tc.function.name;
      if (tc.function?.arguments) slot.arguments += tc.function.arguments;
    }
    mergeReasoning(result.reasoning, d.reasoning_details);
    if (choice.finish_reason) result.finish = choice.finish_reason;
  };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop();
      lines.forEach(handle);
    }
    buffer += decoder.decode();
    if (buffer) handle(buffer);
  } catch (err) {
    if (signal?.aborted) throw new TurnError("Stopped.", "aborted");
    if (err instanceof TurnError) throw err;
    throw new TurnError("The connection to OpenRouter was lost. Try again.", "network");
  }
  result.toolCalls = result.toolCalls.filter(Boolean);
  return result;
}

function costOf(usage, info) {
  if (typeof usage?.cost === "number") return usage.cost; // OpenRouter's own figure, in dollars
  if (!usage || !info || !Number.isFinite(info.input)) return 0;
  return ((usage.prompt_tokens ?? 0) * info.input + (usage.completion_tokens ?? 0) * info.output) / 1e6;
}

function baseBody(settings, info) {
  const body = { model: settings.orModel, stream: true, max_tokens: 16000, usage: { include: true } };
  if (info?.reasoning) body.reasoning = { effort: settings.effort || "medium" };
  return body;
}

// ---------- a turn ----------
/** Same contract as gm.js playTurn. */
export async function playTurn({ campaign, settings, playerText, signal, ui }) {
  const info = await modelInfo(settings.orModel);
  const character = ensureCharacter(structuredClone(campaign.character), campaign.setup);
  const secrets = structuredClone(campaign.secrets ?? { outline: "", notes: [] });
  const once = {}; // what has happened this turn, for rules that apply once a turn
  const start = chaptersEnd(campaign); // older turns are sent as chapters instead (chapters.js)
  const messages = campaign.messages.slice(start); // saved story, Anthropic format
  const events = [];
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
  const orMessages = toOpenAI(messages); // this turn's conversation, OpenAI format
  let sendReasoning = true;

  for (let step = 0; step < 10; step++) {
    ui.thinking(true);
    let current = null;
    const onText = (delta) => {
      if (!current) { current = { kind: "gm", text: "" }; events.push(current); ui.thinking(false); }
      current.text += delta;
      ui.gmText(current, delta);
    };
    const body = { ...baseBody(settings, info), tools: OR_TOOLS,
      messages: addCacheMarks(settings.orModel, systemPrompt(campaign.setup, secrets, memoryOf(campaign)),
        sendReasoning ? orMessages : orMessages.map(({ reasoning_details, ...m }) => m)) };
    let reply;
    try {
      reply = await streamOnce(body, settings.orKey, signal, onText);
    } catch (err) {
      // Some providers refuse returned reasoning; try once more without it.
      if (sendReasoning && err.kind === "api" && orMessages.some((m) => m.reasoning_details) && !current) {
        sendReasoning = false; step--; continue;
      }
      throw err;
    } finally {
      ui.thinking(false);
    }
    cost += costOf(reply.usage, info);

    if (reply.finish === "content_filter") {
      throw new TurnError("The AI declined to continue this scene. Try a different action, or another model.", "refusal");
    }
    if (reply.finish === "length" && reply.toolCalls.length) throw new TurnError("The reply was cut off. Try again.", "other");

    const calls = reply.toolCalls.map((c) => ({ ...c, id: safeId(c.id) }));
    const orMsg = { role: "assistant", content: reply.text };
    if (calls.length) orMsg.tool_calls = calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: c.arguments || "{}" } }));
    if (reply.reasoning.length) orMsg.reasoning_details = reply.reasoning;
    orMessages.push(orMsg);

    const parsed = calls.map((c) => {
      try {
        const input = JSON.parse(c.arguments || "{}");
        return { ...c, input: input && typeof input === "object" && !Array.isArray(input) ? input : {}, bad: !(input && typeof input === "object") };
      } catch { return { ...c, input: {}, bad: true }; }
    });
    const blocks = [];
    if (reply.text) blocks.push({ type: "text", text: reply.text });
    for (const c of parsed) blocks.push({ type: "tool_use", id: c.id, name: c.name, input: c.input });
    if (blocks.length) messages.push({ role: "assistant", content: blocks });

    if (!parsed.length) {
      if (!events.length) throw new TurnError("The AI sent back an empty reply. Try again, or choose another model.", "other");
      break; // the GM has finished
    }

    const results = [];
    for (const c of parsed) {
      let content, isError = false;
      try {
        if (c.bad) throw new Error("The tool's arguments weren't valid JSON. Call it again with a JSON object.");
        const { result, events: evs } = executeTool(c.name, c.input, character, { secrets, difficulty: difficultyOf(campaign.setup), turn: once });
        for (const ev of evs) { events.push(ev); ui.event(ev); }
        ui.sheet(character);
        content = typeof result === "string" ? result : JSON.stringify(result);
      } catch (err) {
        content = String(err?.message ?? err);
        isError = true;
      }
      results.push({ type: "tool_result", tool_use_id: c.id, content, ...(isError ? { is_error: true } : {}) });
      orMessages.push({ role: "tool", tool_call_id: c.id, content: isError ? `Error: ${content}` : content });
    }
    messages.push({ role: "user", content: results });
  }

  return { messages: [...campaign.messages.slice(0, start), ...messages], character, secrets, events, cost };
}

/** Same contract as gm.js writeText. */
export async function writeText({ settings, prompt, signal }) {
  const info = await modelInfo(settings.orModel);
  const reply = await streamOnce({ ...baseBody({ ...settings, effort: "low" }, info), messages: [{ role: "user", content: prompt }] }, settings.orKey, signal);
  const text = reply.text.trim();
  if (reply.finish === "content_filter" || !text) throw new TurnError("The AI didn't write the chapter.", "other");
  return { text, cost: costOf(reply.usage, info) };
}

/** Same contract as gm.js writeOutline. */
export async function writeOutline({ campaign, settings, storySoFar, signal }) {
  const info = await modelInfo(settings.orModel);
  const prompt = outlinePrompt(campaign.setup, campaign.character, storySoFar, storySoFar ? campaign.secrets : null);
  const reply = await streamOnce({ ...baseBody(settings, info), messages: [{ role: "user", content: prompt }] }, settings.orKey, signal);
  if (reply.finish === "content_filter") throw new TurnError("The AI declined to write the outline.", "refusal");
  const text = reply.text.trim();
  if (!text) throw new TurnError("The AI returned an empty outline.", "other");
  return { outline: text, cost: costOf(reply.usage, info) };
}
