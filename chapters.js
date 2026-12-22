// Chapter summaries: when the story grows too long to send in full every turn, its oldest part
// is written up as a chapter of 150 to 250 words. The Game Master then gets the chapters, the
// journal and the newest turns in full, so old events are condensed rather than forgotten.
// The player can read the chapters in the journal as "The story so far".
//
// campaign.chapters = [{title, text, through}], oldest first. through is where the chapter
// ends: a number of turns on the Claude page, a number of saved messages in the standalone
// version. Chapters only ever cover old turns, which Undo and Regenerate never touch.

const MAX_CHAPTERS = 12; // past this, the oldest chapters are merged into one

export function chapterPrompt(setup, character, story, earlier) {
  return `You are keeping the chronicle of a solo role-playing adventure. Below is the next part of the story, as played: the player's actions and the Game Master's narration. Write it up as one chapter of the chronicle, so the Game Master can remember it after the full text is gone.

SETTING: ${setup.world}
THE HERO: ${character.name}${character.cls ? `, ${character.cls}` : ""}${character.concept ? ` (${character.concept})` : ""}
${earlier.length ? `EARLIER CHAPTERS: ${earlier.map((c) => c.title).join("; ")}\n` : ""}
Write:
- First line: a short chapter title (at most 8 words), with no "Chapter" or number.
- Then 150 to 250 words of plain prose, past tense, third person. Say where the hero went and what they did, who they met (names, what each wanted, how each left things with the hero), what they learned, fights won or lost, items gained or lost, promises and debts, and the threads left unresolved. Prefer specific facts to atmosphere.
- Only what happened in the story below. Don't add secrets the hero hasn't learned, or guesses about what comes next.

<story>
${story}
</story>`;
}

export function mergePrompt(setup, character, chapters) {
  return `You are keeping the chronicle of a solo role-playing adventure. These are its earliest chapters. Condense them into one chapter of 200 to 300 words that keeps every name, place, promise, item and unresolved thread a Game Master would need, and drops the rest.

SETTING: ${setup.world}
THE HERO: ${character.name}${character.cls ? `, ${character.cls}` : ""}

First line: a short title for the whole stretch (at most 8 words). Then the prose, past tense, third person.

${chapters.map((c) => `## ${c.title}\n${c.text}`).join("\n\n")}`;
}

/** Splits a written chapter into its title and text. */
export function parseChapter(text) {
  const lines = String(text).trim().split("\n");
  const title = (lines.shift() ?? "").replace(/^[#*\s]+|[*\s]+$/g, "").replace(/^chapter\s*\d*[:.\s-]*/i, "").slice(0, 80) || "Untitled";
  return { title, text: lines.join("\n").trim() };
}

/** Whether the chapters should be merged, and how many of the oldest to merge. */
export const mergeCount = (chapters) => (chapters.length > MAX_CHAPTERS ? Math.ceil(MAX_CHAPTERS / 2) : 0);

/** Where the story still shown in full begins: the end of the last chapter. */
export const chaptersEnd = (campaign) => campaign.chapters?.at(-1)?.through ?? 0;

/** What the Game Master's instructions need from the campaign's memory. */
export const memoryOf = (campaign) => ({ chapters: campaign.chapters ?? [], playerNotes: campaign.playerNotes ?? "" });

/** The chapters for the Game Master's instructions. */
export function chaptersText(chapters) {
  if (!chapters?.length) return "";
  return `

THE STORY SO FAR
The earliest part of this adventure is no longer shown in full; this is its chronicle. Stay consistent with it.
${chapters.map((c, i) => `${i + 1}. ${c.title}\n${c.text}`).join("\n\n")}`;
}
