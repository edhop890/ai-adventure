// The character sheet drawer (on narrow screens) and the in-page Player's Handbook.
import { handbookHtml } from "./handbook.js";

const $ = (sel) => document.querySelector(sel);
const setSheet = (open) => document.body.classList.toggle("sheet-open", open);

$("#btn-sheet")?.addEventListener("click", () => setSheet(!document.body.classList.contains("sheet-open")));
$("#btn-sheet-close")?.addEventListener("click", () => setSheet(false));
$("#sheet-backdrop")?.addEventListener("click", () => setSheet(false));
document.addEventListener("keydown", (e) => { if (e.key === "Escape") setSheet(false); });
$("#btn-home")?.addEventListener("click", () => setSheet(false));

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
