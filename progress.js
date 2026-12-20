// Milestone points: how the hero gains levels. The app keeps the count, so levelling doesn't
// depend on the Game Master remembering, or on its generosity.
// - Completing a quest in the journal gives QUEST_POINTS.done; a failed quest gives QUEST_POINTS.failed.
//   Each quest pays out once (a failed quest later completed gets only the difference).
// - The Game Master may award a deed with update_character milestone: major or notable.
// - POINTS_PER_LEVEL points make a level, up to MAX_LEVEL.

export const POINTS_PER_LEVEL = 6;
export const MAX_LEVEL = 10;
export const QUEST_POINTS = { done: 3, failed: 1 };
export const DEED_POINTS = { major: 2, notable: 1 };

/** Points still owed for a quest in its current state (and marks them paid). */
export function questPoints(q) {
  const value = QUEST_POINTS[q.status] ?? 0;
  const owed = Math.max(0, value - (q.points ?? 0));
  if (owed) q.points = (q.points ?? 0) + owed;
  return owed;
}

/** "4/6 to level 3", or that the highest level is reached. */
export const progressText = (ch) => ch.level >= MAX_LEVEL
  ? `level ${MAX_LEVEL} is the highest`
  : `${ch.milestones ?? 0}/${POINTS_PER_LEVEL} milestone points to level ${ch.level + 1}`;
