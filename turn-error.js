// An error from a Game Master turn, with a kind the page can react to
// ("auth", "rate", "network", "refusal", "aborted", "api" or "other").
export class TurnError extends Error {
  constructor(message, kind) { super(message); this.kind = kind; }
}
