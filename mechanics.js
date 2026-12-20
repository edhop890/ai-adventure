// The app's record of what the rules did in a turn (rolls, sheet and journal changes), and
// clean-up of the Game Master's text. The record goes to the Game Master in the PLAYER's next
// message, never inside its own replies: put there, the model learns to write such blocks
// itself, and then sometimes writes "Journal: ..." in place of actually calling the tool.

const BLOCK = /<(mechanics|app_record)>[\s\S]*?(<\/\1>|$)/gi;

/** The Game Master's text without any mechanics or app_record block it wrote (or that an older save holds). */
export function stripMechanics(text) {
  return String(text ?? "")
    .replace(BLOCK, "")
    .replace(/<\/?(mechanics|app_record)>/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Lines of a mechanics block the Game Master wrote itself that claim a journal or map change. */
export function claimedJournal(text) {
  const lines = [];
  for (const m of String(text ?? "").matchAll(BLOCK)) {
    for (const line of m[0].split("\n")) {
      if (/journal|clue|quest|promise|place|met:/i.test(line) && !/^<\/?/.test(line.trim())) lines.push(line.trim().slice(0, 300));
    }
  }
  return lines;
}

/** The app's record of a turn's rolls and changes, as plain lines (empty if nothing happened). */
export function appRecord(events = []) {
  return events.filter((e) => e.kind === "roll" || e.changes).map((e) => e.kind === "roll"
    ? `Roll: ${e.reason}: ${e.notation} = ${e.total}${e.dc != null ? ` vs ${e.dcLabel ?? "DC"} ${e.dc}, ${e.outcome}` : ""}${e.damage ? `, ${e.damage.total} damage` : ""}`
    : `${e.kind === "journal" ? "Journal" : "Sheet"}: ${e.changes.join("; ")}`).join("\n");
}

/** A reminder for the Game Master about journal changes it described last turn but didn't record. */
export function missedJournalNote(lines) {
  if (!lines?.length) return "";
  return `<app_note>
Last turn you described these journal changes but didn't call update_journal, so they were NOT recorded:
${lines.map((l) => `- ${l}`).join("\n")}
Record any that are still true with update_journal this turn, without mentioning it in the story.
</app_note>`;
}
