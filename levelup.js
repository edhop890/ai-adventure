// The level-up dialog, shared by both versions of the game: the player's growth choice at
// levels 4 and 8 (levels.js). It only asks; the page applies the choice and saves it.
import { TALENTS, MAX_SCORE } from "./levels.js";
import { STATS, STAT_NAMES, mod, fmtMod } from "./rules.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Asks the player for their choice at a growth level. Resolves to a choice, or null if they put it off. */
export function askGrowth(ch, level) {
  const room = (k, n) => ch.stats[k] + n <= MAX_SCORE;
  const options = (n, pick) => STATS.map((k) => `<option value="${k}"${room(k, n) ? "" : " disabled"}${k === pick ? " selected" : ""}>${STAT_NAMES[k]} ${ch.stats[k]} (${fmtMod(mod(ch.stats[k]))})</option>`).join("");
  const first = STATS.find((k) => room(k, 2)) ?? STATS[0];
  const [a, b] = STATS.filter((k) => room(k, 1));
  const talents = Object.entries(TALENTS).filter(([name]) => !ch.talents?.includes(name));
  const d = document.createElement("dialog");
  d.className = "growth-dialog";
  d.innerHTML = `
    <form method="dialog" class="panel">
      <h2>Level ${level}: choose how ${esc(ch.name)} grows</h2>
      <p class="hint">Pick one. It's kept on your sheet, and the Game Master works it into the story.</p>
      <fieldset>
        <label class="choice"><input type="radio" name="kind" value="two" checked> +2 to one ability</label>
        <select name="two" aria-label="Ability to raise by 2">${options(2, first)}</select>
        <label class="choice"><input type="radio" name="kind" value="split"> +1 to two abilities</label>
        <div class="row"><select name="split1" aria-label="First ability">${options(1, a)}</select>
          <select name="split2" aria-label="Second ability">${options(1, b)}</select></div>
        <label class="choice"><input type="radio" name="kind" value="talent"> A Talent</label>
        <div class="talents">${talents.map(([name, t], i) => `
          <label class="talent"><input type="radio" name="talent" value="${esc(name)}"${i ? "" : " checked"}> <span><b>${esc(name)}</b> <small>${esc(t.desc)}</small></span></label>`).join("")}</div>
      </fieldset>
      <p class="error" hidden></p>
      <div class="row"><span class="spacer"></span>
        <button value="later" formnovalidate>Later</button>
        <button value="ok" class="primary">Choose</button>
      </div>
    </form>`;
  document.body.append(d);
  const form = d.querySelector("form");
  // Picking an ability or a Talent selects its option.
  // (On click as well as change: clicking the Talent already highlighted changes nothing, but means it.)
  const pick = (e) => {
    const name = e.target.name ?? "";
    const kind = name === "two" ? "two" : name.startsWith("split") ? "split" : name === "talent" ? "talent" : null;
    if (kind) form.querySelector(`input[name=kind][value=${kind}]`).checked = true;
    if (kind) form.querySelector(".error").hidden = true;
  };
  form.addEventListener("change", pick);
  form.addEventListener("click", pick);
  let choice = null;
  form.addEventListener("submit", (e) => {
    if (e.submitter?.value !== "ok") return;
    const f = new FormData(form);
    const kind = f.get("kind");
    if (kind === "two") choice = { kind: "ability", plus: { [f.get("two")]: 2 } };
    else if (kind === "split") {
      if (f.get("split1") === f.get("split2")) {
        e.preventDefault();
        const err = form.querySelector(".error"); err.textContent = "Choose two different abilities."; err.hidden = false;
        return;
      }
      choice = { kind: "ability", plus: { [f.get("split1")]: 1, [f.get("split2")]: 1 } };
    } else choice = { kind: "talent", name: f.get("talent") };
  });
  return new Promise((resolve) => {
    d.addEventListener("close", () => { d.remove(); resolve(choice); }, { once: true });
    d.showModal();
  });
}
