// What a turn sends and which tools it offers, for an adventure or a character chat (chat.js).
// Used by both AI services (gm.js, openrouter.js), so they stay the same.
import { sheetText, ensureCharacter, difficultyOf } from "./rules.js";
import { TOOLS, systemPrompt } from "./prompt.js";
import { executeTool } from "./engine.js";
import { freshNamesText } from "./names.js";
import { memoryOf } from "./chapters.js";
import { isChat, CHAT_TOOLS, chatTool, chatSystemPrompt, personaText, ensurePersona } from "./chat.js";

/**
 * Sets up one turn. character and secrets are this turn's copies, changed by the tools.
 * Returns {character, system, tools, intro: [texts before the player's message], run(name, input)}.
 */
export function turnKit(campaign, secrets) {
  const once = {}; // what has happened this turn, for rules that apply once a turn
  if (isChat(campaign.setup)) {
    const character = ensurePersona(structuredClone(campaign.character));
    return {
      character,
      system: `${chatSystemPrompt(campaign.setup, secrets, memoryOf(campaign))}\n\nThe player's latest message begins with their persona and journal in <persona> tags.`,
      tools: CHAT_TOOLS,
      intro: [`<persona>\n${personaText(character)}\n</persona>`],
      run: (name, input) => chatTool(name, input, character, { secrets, turn: once }),
    };
  }
  const character = ensureCharacter(structuredClone(campaign.character), campaign.setup);
  const names = freshNamesText(campaign.setup); // a few new names, drawn at random in the world's style
  const intro = [`<character_sheet>\n${sheetText(character)}\n</character_sheet>`, ...(names ? [names] : [])];
  character.news = []; // the player's level-up choices go to the Game Master once, in the sheet above
  return {
    character,
    system: systemPrompt(campaign.setup, secrets, memoryOf(campaign)),
    tools: TOOLS,
    intro,
    run: (name, input) => executeTool(name, input, character, { secrets, difficulty: difficultyOf(campaign.setup), turn: once }),
  };
}
