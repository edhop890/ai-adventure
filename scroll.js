// Where the story view scrolls to. New replies are shown from their start, so the player
// reads from the top, and once a reply starts the page stops moving under them.
const log = () => document.querySelector("#log");
const narrow = () => window.innerWidth <= 800; // on narrow screens the whole page scrolls, not the story box

/** Scrolls to the newest part of the story. */
export function scrollToEnd() {
  const l = log();
  l.scrollTop = l.scrollHeight;
  if (narrow()) window.scrollTo(0, document.body.scrollHeight);
}

// How far el is below the top of the story view (just under the top bar).
function offset(el) {
  return narrow()
    ? el.getBoundingClientRect().top - (document.querySelector(".topbar")?.offsetHeight ?? 0) - 8
    : el.getBoundingClientRect().top - log().getBoundingClientRect().top - 8;
}
function scrollBy(px) {
  if (narrow()) window.scrollBy(0, px); else log().scrollTop += px;
}

// A reply that has only just begun can't be scrolled to the top yet: there's nothing below it.
// So it's "pinned": as more text arrives, nudge() moves it up until it reaches the top.
let pinned = null;

/**
 * Scrolls so that an entry sits at the top of the story view, now or as soon as there's room.
 * target is the entry, or a function that finds it (for views that are redrawn as text arrives).
 */
export function showStart(target) {
  if (!target) return scrollToEnd();
  pinned = typeof target === "function" ? target : () => target;
  nudge();
}

/** Call after the story grows: moves a pinned reply further up, never past the top. */
export function nudge() {
  const el = pinned?.();
  if (!el?.isConnected) { pinned = null; return; }
  const d = offset(el);
  if (d > 1) scrollBy(d);
  if (offset(el) <= 1) pinned = null; // it has reached the top
}

// Once the player scrolls or types, the page is theirs: stop moving it.
for (const ev of ["wheel", "touchmove", "keydown", "mousedown"]) {
  window.addEventListener(ev, () => { pinned = null; }, { passive: true, capture: true });
}

/** Shows the start of the Game Master's latest reply (used when opening an adventure). */
export function showLatestTurn() {
  const entries = [...log().querySelectorAll(".entry")];
  const lastPlayer = entries.findLastIndex((e) => e.classList.contains("player"));
  const reply = entries.slice(lastPlayer + 1).find((e) => !e.classList.contains("notice") && !e.classList.contains("thinking"));
  if (reply) showStart(reply); else scrollToEnd();
}

/** Runs fn (which redraws the story) without moving what the player is looking at. */
export function keepPlace(fn) {
  const l = log(), top = l.scrollTop, y = window.scrollY;
  pinned = null;
  fn();
  l.scrollTop = top;
  window.scrollTo(0, y);
}
