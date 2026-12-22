// The Player's Handbook: every rule the game uses, built from the same data as the game itself
// (rules.js), so the handbook can't drift out of step with the code.
import { STATS, STAT_NAMES, SKILLS, WEAPONS, SPELLS, CLASSES, FEATURES, DIFFICULTIES, ENEMY_GUIDE, fmtMod } from "./rules.js";
import { KINDS, MAX_COMPANIONS } from "./companions.js";
import { POINTS_PER_LEVEL, MAX_LEVEL, QUEST_POINTS, DEED_POINTS } from "./progress.js";
import { TALENTS, GROWTH_LEVELS, MAX_SCORE } from "./levels.js";

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const table = (head, rows) => `<div class="table-wrap"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead>
<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const list = (xs) => xs.join(", ");

const ABILITY_USES = {
  STR: "Melee weapon attacks and damage (except finesse weapons, if Dexterity is higher), Athletics, lifting, breaking, grappling.",
  DEX: "Ranged weapons, finesse weapons (if higher than Strength), Acrobatics, Sleight of Hand, Stealth, dodging traps and blasts. Rogues, Rangers and Bards add it to AC (up to +2).",
  CON: "Hit points at level 1 and every level gained, and resisting poison, disease and exhaustion.",
  INT: "Wizards' spells, Arcana, History, Investigation, Nature, Religion.",
  WIS: "Clerics' and Rangers' spells, Animal Handling, Insight, Medicine, Perception, Survival, resisting charms.",
  CHA: "Bards' spells, Deception, Intimidation, Performance, Persuasion.",
};

const SECTIONS = [
  ["playing", "How play works"],
  ["abilities", "Abilities"],
  ["proficiency", "Proficiency bonus"],
  ["checks", "Checks and saving throws"],
  ["skills", "Skills"],
  ["combat", "Combat"],
  ["weapons", "Weapons"],
  ["enemies", "Enemies"],
  ["solo", "Solo play: difficulty, luck and defeat"],
  ["magic", "Magic"],
  ["spells", "Spell list"],
  ["features", "Class features"],
  ["classes", "Classes"],
  ["rests", "Hit points, rests and levels"],
  ["companions", "Companions"],
  ["journal", "The journal and the story so far"],
  ["map", "The map of places"],
  ["chat", "Conversations with a character"],
  ["outline", "The Game Master's secret outline"],
];

export function handbookHtml() {
  const classesWithSpells = Object.keys(CLASSES).filter((c) => CLASSES[c].casting);
  const proficientIn = (key) => Object.keys(CLASSES).filter((c) => CLASSES[c].weapons.includes(key));
  const allClasses = Object.keys(CLASSES).length;

  return `
<h1>Player's Handbook</h1>
<p class="lede">Every rule the game uses. The rules run in the app's own code, not in the AI, so the Game Master
can't fudge a roll or invent a bonus. It names what you're attempting and sets the numbers that belong to the world
(how hard a task is, an enemy's armour), and the app rolls the dice.</p>

<nav class="toc"><h2>Contents</h2><ol>${SECTIONS.map(([id, t]) => `<li><a href="#hb-${id}">${t}</a></li>`).join("")}</ol></nav>

<section id="hb-playing">
<h2>How play works</h2>
<ul>
  <li>Type what your character does or says. The Game Master describes what happens and stops when you need to decide.</li>
  <li>When the outcome is uncertain, the Game Master calls for a roll. Every roll appears in the story as a dice card,
      showing the dice, your bonuses and the target number.</li>
  <li>Your character sheet updates by itself: hit points, spell slots, gold, items and notes.</li>
  <li>To speak to the Game Master out of character, put your words in square brackets: <em>[How badly hurt is the ogre?]</em></li>
  <li><strong>Undo last turn</strong> takes back your last action and everything that followed it, including any dice.</li>
  <li>Your character can be hurt and can die. The Game Master is told to be a fair referee, not a flatterer.</li>
</ul>
</section>

<section id="hb-abilities">
<h2>Abilities</h2>
<p>Every character has six ability scores, rolled when you make the character: four six-sided dice, dropping the lowest,
six times (scores from 3 to 18, usually 10 to 15). Each score gives a <strong>modifier</strong>, which is what gets added to rolls.</p>
${table(["Score", "Modifier"], [[1], [2, 3], [4, 5], [6, 7], [8, 9], [10, 11], [12, 13], [14, 15], [16, 17], [18, 19], [20]]
  .map((r) => [r.join("–"), fmtMod(Math.floor((r[0] - 10) / 2))]))}
<p class="note">The modifier is (score − 10) ÷ 2, rounded down.</p>
${table(["Ability", "What it's used for"], STATS.map((s) => [`<strong>${STAT_NAMES[s]}</strong> (${s})`, ABILITY_USES[s]]))}
</section>

<section id="hb-proficiency">
<h2>Proficiency bonus</h2>
<p>Things your character is trained in (their class's skills, saving throws and weapons, and their spells) add a
<strong>proficiency bonus</strong>, which grows with level.</p>
${table(["Level", "1–4", "5–8", "9–12", "13–16", "17–20"], [["Proficiency bonus", "+2", "+3", "+4", "+5", "+6"]])}
</section>

<section id="hb-checks">
<h2>Checks and saving throws</h2>
<p><strong>Check</strong> = d20 + ability modifier + proficiency bonus (only if trained in that skill or save).
Meet or beat the difficulty class (DC) to succeed.</p>
${table(["DC", "Difficulty"], [["10", "Easy"], ["13", "Moderate"], ["15", "Hard"], ["18", "Very hard"], ["20+", "Nearly impossible"]])}
<ul>
  <li><strong>Skill checks</strong> use the skill's ability (see below). <strong>Ability checks</strong> use an ability
      on its own, with no proficiency, for things no skill covers.</li>
  <li><strong>Saving throws</strong> resist something: a poison (Constitution), a fall or blast (Dexterity),
      a charm (Wisdom). Each class is trained in two.</li>
  <li><strong>Advantage:</strong> roll the d20 twice and keep the higher, when circumstances help (the target is unaware,
      you have time and the right tools). <strong>Disadvantage:</strong> keep the lower (darkness, being restrained).
      The dice card shows both dice.</li>
  <li><strong>Bonus dice:</strong> some effects add a die, such as the 1d4 from a Cleric's Blessing.</li>
  <li>A check doesn't fail automatically on a 1 or succeed on a 20; only attacks do that.</li>
</ul>
</section>

<section id="hb-skills">
<h2>Skills</h2>
${table(["Skill", "Ability", "Trained by"], Object.entries(SKILLS).map(([sk, ab]) => [sk, STAT_NAMES[ab],
  list(Object.keys(CLASSES).filter((c) => CLASSES[c].skills.includes(sk))) || "—"]))}
</section>

<section id="hb-combat">
<h2>Combat</h2>
<p>Fights are played turn by turn: you act, then each enemy acts. The Game Master keeps track of enemies' hit points
and describes how hurt they look rather than giving numbers.</p>
<h3>Your attacks</h3>
<p><strong>Attack roll</strong> = d20 + ability modifier + proficiency bonus (if your class is trained with the weapon).
Meet or beat the target's armour class (AC) to hit.</p>
<ul>
  <li><strong>Which ability:</strong> Strength for melee weapons, Dexterity for ranged weapons, and whichever is higher
      for finesse weapons.</li>
  <li><strong>Damage</strong> = the weapon's dice + the same ability modifier (at least 1).</li>
  <li><strong>Natural 20</strong> (the die shows 20): always hits, and is a <strong>critical hit</strong>, which rolls
      every damage die twice. Bonuses aren't doubled.</li>
  <li><strong>Natural 1:</strong> always misses.</li>
  <li><strong>Unarmed strikes:</strong> Strength + proficiency to hit, 1 + Strength modifier damage.</li>
  <li><strong>Improvised weapons</strong> (anything not on the weapons table): 1d4 damage, with no proficiency bonus.</li>
  <li>You can only attack with weapons in your inventory.</li>
</ul>
<h3>Enemy attacks</h3>
<p>The enemy rolls d20 + its attack bonus against <strong>your AC</strong>. Natural 20s and 1s work the same way.
Damage comes straight off your hit points.</p>
<h3>Armour class</h3>
<p>Your AC comes from your class's armour (see Classes). Rogues, Rangers and Bards add their Dexterity modifier, up to +2.
A Wizard's Warding Shield adds +5 to your AC until the encounter ends (the Game Master ends it when the fight is over) or you rest.</p>
<h3>At 0 hit points</h3>
<p>You fall unconscious and are dying. Unless an ally or a lucky turn saves you, the adventure may end, and you choose
whether to go on with a new character.</p>
</section>

<section id="hb-weapons">
<h2>Weapons</h2>
<p>An item counts as a weapon if its name contains one of these words ("Elven longsword" is a longsword).
<strong>Finesse</strong> weapons use Strength or Dexterity, whichever is higher.</p>
${table(["Weapon", "Damage", "Type", "Classes trained with it"], Object.entries(WEAPONS)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([k, w]) => { const p = proficientIn(k); return [cap(k), w.dice, cap(w.type), p.length === allClasses ? "All" : list(p)]; }))}
</section>

<section id="hb-enemies">
<h2>Enemies</h2>
<p>The Game Master decides each enemy's numbers when it appears and is told to keep them consistent. Its guide
depends on the difficulty you chose (see <a href="#hb-solo">Solo play</a>), and is for a hero at the level they started at:</p>
${Object.keys(DIFFICULTIES).map((key) => `<h3>${cap(key)}</h3>
${table(["Enemy", "AC", "Hit points", "To hit", "Damage", "Saves"], ENEMY_GUIDE[key].map(([kind, ac, hp, hit, dmg, saves]) =>
  [kind, ac, hp || "drops at the first hit", fmtMod(hit), dmg, fmtMod(saves)]))}`).join("\n")}
<p class="note">Starting at a higher level doesn't make enemies tougher. As you gain levels beyond your starting level,
the Game Master raises their numbers a little (about +1 to AC and to hit, and a quarter more hit points, for every two
levels) or sends more of them. It's told never to badly outnumber you: at most one tough enemy, or one average enemy
with a couple of minions, or a handful of minions.</p>
</section>

<section id="hb-solo">
<h2>Solo play: difficulty, luck and defeat</h2>
<p>You adventure alone, with no party to share the blows, so the game is tuned for one hero. You choose the
difficulty and starting level when you begin; the difficulty can be changed later in <strong>Settings</strong>.</p>
${table(["Difficulty", "Enemies", "Luck points", "At 0 hit points"], Object.entries(DIFFICULTIES).map(([key, d]) =>
  [`<strong>${cap(key)}</strong>`, key === "hard" ? "Full strength, as for a party" : key === "gentle" ? "Weaker and fewer" : "Cut down for one hero", d.luck,
   d.death ? "You are dying, and may die" : "Defeated, not dead"]))}
<h3>Starting level</h3>
<p>Begin at level 1 to 5 (level 3 is recommended for solo play). Each level above 1 adds the average roll of your
hit die + Constitution modifier (at least 1) to your hit points, and your proficiency bonus, spell slots, cantrips
and Sneak Attack are those of your level.</p>
<h3>Luck points</h3>
<ul>
  <li>Press <strong>🍀 Luck</strong> by the Send button before sending, and your next roll is tilted one step your way:
      your attack, check, save or spell attack goes from disadvantage to a normal roll, or from normal to advantage;
      an enemy's attack on you goes from advantage to normal, or from normal to disadvantage.</li>
  <li>The point is spent only if the roll could be improved. Your sheet shows how many are left.</li>
  <li>All luck points come back after a long rest.</li>
</ul>
<h3>Defeated, not dead</h3>
<p>On Gentle and Standard, a hero who drops to 0 hit points loses the fight but doesn't die. The story cuts to what
follows (you wake captured, robbed, left for dead, or rescued by someone with their own price) and the defeat costs you
something real: gear, gold, time, or what you were fighting for. Then you're back on your feet with at least 1 hit point.
On Hard, 0 hit points means you are dying, and unless someone saves you, the adventure may end.</p>
</section>

<section id="hb-magic">
<h2>Magic</h2>
<p>${list(classesWithSpells.map((c) => `${c}s cast with ${STAT_NAMES[CLASSES[c].casting]}`))}.
Fighters and Rogues have no spells. You can only cast spells on your sheet.
A cleric's spells are prayers: the Game Master describes them as answered, not commanded.</p>
<ul>
  <li><strong>Spell attack</strong> = d20 + proficiency bonus + casting modifier, against the target's AC.
      Natural 20s and 1s work as for weapons.</li>
  <li><strong>Spell save DC</strong> = 8 + proficiency bonus + casting modifier. The target rolls d20 + its save bonus;
      if it meets or beats your DC it resists. Some spells still do half damage on a successful save.</li>
  <li><strong>Healing</strong> = the spell's dice + casting modifier (at least 1).</li>
  <li><strong>Cantrips</strong> cost nothing and can be cast at will. Damaging cantrips roll twice as many dice from
      level 5, and three times as many from level 11.</li>
  <li><strong>Other spells</strong> use one spell slot each. Slots come back after a long rest.</li>
</ul>
${table(["Level", ...Array.from({ length: 10 }, (_, i) => i + 1)], [
  ["Spell slots: Wizard, Cleric, Bard", ...Array.from({ length: 10 }, (_, i) => Math.min(i + 2, 9))],
  ["Spell slots: Ranger", ...Array.from({ length: 10 }, (_, i) => Math.ceil((i + 1) / 2))],
])}
<p class="note">Wizards, Clerics and Bards have level + 1 slots (at most 9); Rangers have half their level, rounded up.</p>
</section>

<section id="hb-spells">
<h2>Spell list</h2>
${classesWithSpells.map((c) => `<h3>${c}</h3>
${table(["Spell", "Cost", "How it works", "Dice", "Effect"], Object.entries(SPELLS).filter(([, s]) => s.cls === c).map(([name, s]) => [
  `<strong>${esc(name)}</strong>`,
  s.cantrip ? "Cantrip" : "1 slot",
  s.kind === "attack" ? "Spell attack vs AC" : s.kind === "save" ? `${STAT_NAMES[s.save]} save${s.half ? " (half on success)" : ""}` : s.kind === "heal" ? "Healing" : "No roll",
  s.dice ? `${s.dice}${s.kind === "heal" ? " + modifier" : ""}` : "—",
  esc(s.desc),
]))}`).join("")}
</section>

<section id="hb-features">
<h2>Class features</h2>
${table(["Feature", "Class", "Rule"], Object.entries(FEATURES).map(([f, x]) => [
  `<strong>${f}</strong>`, list(Object.keys(CLASSES).filter((c) => (CLASSES[c].features ?? []).includes(f))),
  f === "Sneak Attack" ? `${x.desc} Extra damage: 1d6 per two levels, rounded up (1d6 at level 1, 2d6 at 3, 3d6 at 5).` : x.desc,
]))}
</section>

<section id="hb-classes">
<h2>Classes</h2>
${table(["Class", "Hit die", "Armour (AC)", "Trained skills", "Trained saves", "Magic and features"],
  Object.entries(CLASSES).map(([n, c]) => [
    `<strong>${n}</strong>`, `d${c.hitDie}`,
    `${c.ac}${["Rogue", "Ranger", "Bard"].includes(n) ? " + DEX (up to +2)" : ""}`,
    list(c.skills), list(c.saves.map((s) => STAT_NAMES[s])),
    list([...(c.casting ? [`Spells (${STAT_NAMES[c.casting]})`] : []), ...(c.features ?? [])]) || "—",
  ]))}
<h3>Starting equipment</h3>
${table(["Class", "Items", "Gold"], Object.entries(CLASSES).map(([n, c]) => [`<strong>${n}</strong>`, list(c.items), c.gold]))}
</section>

<section id="hb-rests">
<h2>Hit points, rests and levels</h2>
<ul>
  <li><strong>Starting hit points</strong> at level 1 = your class's hit die (its highest number) + Constitution modifier.
      If you start at a higher level, see <a href="#hb-solo">Solo play</a>.</li>
  <li><strong>Short rest</strong> (about an hour): regain one roll of your hit die + Constitution modifier (at least 1),
      and Second Wind comes back.</li>
  <li><strong>Long rest</strong> (a night's sleep, at most once a day): all hit points, spell slots, features and luck points come back.</li>
  <li><strong>Levelling up</strong> comes from <strong>milestone points</strong>, which the app counts (the bar under your name):
      <ul>
        <li>Completing a quest: <strong>${QUEST_POINTS.done}</strong> points, automatically. A failed quest: <strong>${QUEST_POINTS.failed}</strong>. Each quest counts once.</li>
        <li>A major deed (a boss beaten or outwitted, a central mystery solved, a feud settled): <strong>${DEED_POINTS.major}</strong>.
            A notable one (a hard fight survived, a dangerous place crossed, an important ally won): <strong>${DEED_POINTS.notable}</strong>.
            The Game Master decides these, at most one a turn, and a deed counts the same however you did it: sparing, persuading
            or outwitting a foe is worth as much as killing them.</li>
        <li>Every <strong>${POINTS_PER_LEVEL}</strong> points make a level, up to level ${MAX_LEVEL}. Asking for a level doesn't earn one.</li>
      </ul>
      Each level adds one roll of your hit die + Constitution modifier (at least 1) to your maximum hit points. Proficiency bonus, spell
      slots, cantrips and Sneak Attack grow as the tables above show.</li>
  <li>Ask the Game Master for a rest when it makes sense in the story; it decides whether you can rest safely.</li>
</ul>
<h3>Growing at levels ${GROWTH_LEVELS.join(" and ")}</h3>
<p>At levels ${GROWTH_LEVELS.join(" and ")} you choose how your hero grows: <strong>+2 to one ability</strong>, <strong>+1 to two</strong>
(no score above ${MAX_SCORE}), or a <strong>Talent</strong>. A button on your sheet opens the choice, and you can put it off until later.
A better Constitution modifier adds hit points for every level you have. The Game Master works your choice into the story.</p>
${table(["Talent", "What it gives"], Object.entries(TALENTS).map(([n, t]) => [`<strong>${n}</strong>`, esc(t.desc)]))}
<p><strong>Extra Attack:</strong> Fighters and Rangers attack twice each turn from level 5.</p>
</section>

<section id="hb-companions">
<h2>Companions</h2>
<p>Up to ${MAX_COMPANIONS} companions can travel with you. Someone becomes a companion when they choose to travel with you
and share your dangers: hired, rescued, befriended, sworn, or simply asked. You can invite someone, and they decide in character:
they may agree, refuse or bargain. Once they join, they appear on your sheet. They stay people with their own minds:
they may argue, refuse, or leave if badly treated. Only their fighting numbers come from the table below.</p>
<ul>
  <li><strong>The Game Master runs them in fights.</strong> After you act, each companion who's still up does one thing:
      attacks, uses their talent, guards or helps. You can ask them for something, and they'll usually agree if it's reasonable.</li>
  <li><strong>Their numbers come from their type and your level</strong>, so they grow with you but never outshine you.
      Their hit points are a share of yours, and their attack bonus is your proficiency bonus plus a little.</li>
  <li>Enemies can attack them. At 0 hit points a companion is <strong>down</strong>, out of the fight. On Gentle and Standard
      they survive, badly hurt; on Hard they may die unless someone tends them.</li>
  <li>A short rest heals half their wounds and a long rest all of them; either brings their talent back.</li>
  <li>With companions beside you, the Game Master makes fights a little harder: about one more minion, or a sturdier enemy, for each.</li>
</ul>
${table(["Type", "AC", "Hit points", "To hit", "Damage", "Talent (once per rest)"], Object.values(KINDS).map((k) =>
  [`<strong>${k.label}</strong>`, k.ac, `${Math.round(k.hp * 100)}% of yours`, `proficiency +${k.hit}`, `${k.damage} (${k.weapon}, ${k.range})`, `<strong>${k.talent}:</strong> ${esc(k.talentDesc)}`]))}
<p class="note">Luck points are yours alone: you can spend one against an enemy attacking a companion, but not on a companion's own attack.</p>
</section>

<section id="hb-journal">
<h2>The journal and the story so far</h2>
<p>The <strong>Journal</strong> tab, beside your character sheet, is your hero's memory, and the Game Master's too.</p>
<ul>
  <li><strong>Quests, clues, people and promises</strong> are written in by the Game Master as they happen. It records only
      what your hero has seen or been told, never its secrets. Each change also appears in the story as a 📓 line.
      People you've only heard of are marked so. When the clue list grows long, the oldest clues move to
      <strong>Older clues</strong> below it rather than being lost.</li>
  <li>If the Game Master describes a journal change without actually recording it, a notice says so, and it's reminded next turn.</li>
  <li><strong>Your own notes</strong> are yours to write. The Game Master reads them too, as what you believe, not as facts.</li>
  <li><strong>The story so far:</strong> when an adventure grows long, its oldest part is written up as a short chapter,
      and the chapter is sent to the Game Master instead of the full text. Nothing is deleted: the full story stays in your save.
      After twelve chapters, the oldest six are condensed into one.</li>
  <li>The journal goes back with Undo and Regenerate, like the rest of your sheet.</li>
</ul>
</section>

<section id="hb-map">
<h2>The map of places</h2>
<p>The <strong>Map</strong> tab draws the places your hero has been to or heard of, joined by the routes between them.
<strong>⤢ Larger</strong> opens it full size.</p>
<ul>
  <li>Filled circles are places you've visited; dashed ones you've only heard of. A ring marks where you are now.</li>
  <li>Colours show regions. Dashed lines are routes you haven't travelled both ends of; labels say how far or how.</li>
  <li>A place inside another (an inn in a town, a chapel in a castle) is drawn as a small circle joined to it by a dotted line.</li>
  <li>It shows how places connect, not true distances or directions: it's a diagram, not a surveyed map.</li>
  <li>The Game Master records places as you hear of them and reach them, and it is told to keep distances consistent
      with what's recorded.</li>
</ul>
</section>

<section id="hb-chat">
<h2>Conversations with a character</h2>
<p>Instead of an adventure, you can choose <strong>a conversation with a character</strong> when you begin
(on the Claude page). The AI plays that character, narrates the scene, and plays anyone else the scenario needs.
There are no dice or rules: it's pure conversation and story.</p>
<ul>
  <li><strong>The character:</strong> two come with the game, and you can write your own with <strong>＋ New character</strong>:
      name, appearance, personality, scenario, and optionally a first message, example dialogue and instructions for the AI.
      Write {{user}} for your name and {{char}} for theirs. Editing a character that came with the game keeps your version;
      you can restore the original.</li>
  <li><strong>View</strong> shows a character's whole profile, from which you can choose, edit or delete them. Deleting one you wrote is for good;
      deleting one that came with the game only takes it off your list, and you can bring it back. Conversations already begun keep their character.</li>
  <li><strong>You:</strong> a persona with a name, appearance and background. Saved personas can be chosen again for later chats.</li>
  <li>A chat keeps its own copy of the character, so editing a character later doesn't change a conversation already begun.</li>
  <li>The journal, your own notes, chapters of the story so far, Undo and Regenerate all work as in an adventure.</li>
</ul>
</section>

<section id="hb-outline">
<h2>The Game Master's secret outline</h2>
<p>Before an adventure begins, the Game Master privately plans it: the truth behind the mystery, who knows what,
where the clues are, and how it might end. It consults the outline every turn, and notes new facts it invents, so the
story stays consistent. You can read it in <strong>Settings</strong> under <em>Show it (spoilers!)</em>, but the game
is more fun if you don't.</p>
</section>`;
}
