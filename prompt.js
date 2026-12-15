// The Game Master's instructions and tools, shared by both versions of the game.

export const TOOLS = [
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
- Keep the character sheet accurate with update_character whenever HP, gold, items or level change. The player's latest message begins with the current sheet in <character_sheet> tags; treat it as the truth.
- Keep people, places and facts consistent. Give non-player characters their own names, goals and voices.
- If the character reaches 0 HP, they are dying or dead: narrate it seriously, and let the player decide whether to continue with a new character.
- Content: write like a good adventure novel for a general audience. Peril, battles and dark themes are fine; keep violence free of gratuitous gore, and include no sexual content. If the player steers somewhere you won't go, redirect within the story.
- Messages in square brackets [like this] are the player speaking to you out of character; answer them briefly out of character, then return to the story.`;
}

export function validRoll(input) {
  return input && typeof input.notation === "string" && typeof input.reason === "string"
    && (input.dc === undefined || Number.isInteger(input.dc))
    && (input.advantage === undefined || ["none", "advantage", "disadvantage"].includes(input.advantage));
}

export function validUpdate(input) {
  if (!input || typeof input !== "object") return false;
  const intOk = (v) => v === undefined || Number.isInteger(v);
  const listOk = (v) => v === undefined || (Array.isArray(v) && v.every((x) => typeof x === "string"));
  return intOk(input.hp_change) && intOk(input.gold_change) && intOk(input.level_up)
    && listOk(input.add_items) && listOk(input.remove_items)
    && (input.note === undefined || typeof input.note === "string");
}

