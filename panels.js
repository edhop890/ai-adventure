// The character sheet drawer (on narrow screens) and the in-page Player's Handbook.
import { handbookHtml } from "./handbook.js";

const $ = (sel) => document.querySelector(sel);
const setSheet = (open) => document.body.classList.toggle("sheet-open", open);

$("#btn-sheet")?.addEventListener("click", () => setSheet(!document.body.classList.contains("sheet-open")));
$("#btn-sheet-close")?.addEventListener("click", () => setSheet(false));
$("#sheet-backdrop")?.addEventListener("click", () => setSheet(false));
document.addEventListener("keydown", (e) => { if (e.key === "Escape") setSheet(false); });
$("#btn-home")?.addEventListener("click", () => setSheet(false));

// Character and Journal tabs in the side panel.
for (const tab of document.querySelectorAll(".tabs [data-tab]")) {
  tab.addEventListener("click", () => {
    for (const t of document.querySelectorAll(".tabs [data-tab]")) {
      const on = t === tab;
      t.setAttribute("aria-selected", on ? "true" : "false");
      $(`#${t.dataset.tab}`).hidden = !on;
    }
  });
}

// The places diagram, larger, in a dialog: a copy of what's in the Map tab.
const mapDlg = $("#map-dialog");
$("#btn-map-large")?.addEventListener("click", () => {
  $("#map-large").innerHTML = $("#map").innerHTML;
  setSheet(false);
  mapDlg.showModal();
});
$("#btn-map-close")?.addEventListener("click", () => mapDlg.close());
mapDlg?.addEventListener("click", (e) => { if (e.target === mapDlg) mapDlg.close(); });

// The handbook as a panel on this page (the Claude page can't open another tab of itself).
const dlg = $("#handbook");
if (dlg) {
  $("#btn-handbook").addEventListener("click", () => {
    if (!$("#handbook-body").innerHTML) $("#handbook-body").innerHTML = handbookHtml();
    setSheet(false);
    dlg.showModal();
  });
  $("#btn-handbook-close").addEventListener("click", () => dlg.close());
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg) { dlg.close(); return; } // a click on the backdrop
    const a = e.target.closest("a[href^='#']");
    if (!a) return;
    e.preventDefault();
    dlg.querySelector(a.getAttribute("href"))?.scrollIntoView({ block: "start" });
  });
}

// The luck button: when it's on, sending adds a note that the player spends a luck point,
// and the Game Master sets luck on the next roll. The sheet says how many are left.
const luckBtn = $("#btn-luck");
if (luckBtn) {
  const left = () => Number($("#sheet .luck")?.dataset.luck ?? 0);
  const setLuck = (on) => luckBtn.setAttribute("aria-pressed", on ? "true" : "false");
  const refresh = () => {
    luckBtn.disabled = left() <= 0;
    luckBtn.textContent = `🍀 Luck (${left()})`;
    if (luckBtn.disabled) setLuck(false);
  };
  luckBtn.addEventListener("click", () => setLuck(luckBtn.getAttribute("aria-pressed") !== "true"));
  new MutationObserver(refresh).observe($("#sheet"), { childList: true, subtree: true });
  refresh();
  // Capture phase, so the note is added before the game reads the box.
  document.addEventListener("submit", (e) => {
    if (e.target.id !== "action-form" || luckBtn.getAttribute("aria-pressed") !== "true") return;
    const box = $("#action");
    if (!box.value.trim()) return;
    box.value = `${box.value.trim()}\n[I spend a luck point on my next roll.]`;
    setLuck(false);
  }, true);
}
