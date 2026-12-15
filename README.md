# AI Adventure

A solo role-playing game in your web browser, with Claude as the Game Master.
Make a character, pick a world and a style of play, and the AI runs the story.
Dice rolls and the character sheet are handled by the app, so the rules stay fair.

There are two versions of the same game:

- **The Claude page** (`claude.html`): published as a private page in your Claude
  account. It needs no API key: Claude answers through your own Claude plan, and
  campaigns are saved in the page's private database, so they follow you to any
  device where you're signed in to Claude.
- **The standalone version** (`index.html`): works in any browser with your own
  Anthropic API key, hosted on GitHub Pages or your own computer. Described below.

Campaigns don't move between the two versions.

## Playing the standalone version

The game is a plain web page with no server. You need:

1. **An Anthropic API key.** Sign in at <https://console.anthropic.com>, add some credit,
   create a key, and **set a monthly spending limit** there. API usage is billed
   separately from a Claude.ai subscription.
2. **A place to open the page:**
   - **GitHub Pages (any device):** in this repository go to *Settings → Pages*,
     choose *Deploy from a branch*, branch `main`, folder `/ (root)`, and save.
     After a minute the game is at `https://<your-username>.github.io/<repo-name>/`.
     On a free GitHub account, Pages only works for public repositories.
     The code holds no secrets, so making it public is safe.
   - **On your own computer:** download the repository, open a terminal in its
     folder and run `python3 -m http.server 8000`, then open <http://localhost:8000>.
     (Opening `index.html` directly from disk won't work, because browsers block
     JavaScript modules loaded from files.)
3. Open **Settings** in the game and paste your API key. It is stored only in that
   browser on that device and sent only to Anthropic.

## Saves

Campaigns are saved automatically in the browser you play in. They do **not**
sync between devices. To move a campaign, or keep a backup, use **Save file** on
the campaign list to download it, then **Import a save file** on the other device.
Clearing your browser's site data deletes your campaigns, so keep backups of
ones you care about.

## Costs

The header shows an estimate of what the current campaign has cost. Every turn
re-sends the story so far, so long campaigns cost more per turn; prompt caching
makes the repeated part about ten times cheaper. Rough guide for a 100-turn
evening: around $1–3 on Claude Opus 5.5, less on Sonnet 5.5, pennies on Haiku 5.5.
You can switch model and thinking effort in Settings at any time.

## How the rules work

The AI only names actions; the app does the maths, so it can't fudge them.

- **Checks and saving throws:** a d20 plus the relevant ability modifier, plus your
  proficiency bonus (+2, rising with level) if your class is trained in that skill or save.
- **Attacks:** a d20 plus Strength (heavy weapons), Dexterity (bows) or whichever is
  better (finesse weapons such as daggers and rapiers), plus proficiency if your class
  is trained with the weapon, against the target's armour class. A natural 20 is a
  critical hit and doubles the damage dice. Enemy attacks are rolled against your AC
  and the damage comes off your hit points automatically.
- **Spells:** Wizards (Intelligence), Clerics and Rangers (Wisdom) and Bards (Charisma)
  each know a few spells. Cantrips are unlimited; other spells use spell slots, which
  come back after a long rest. Spells can't be cast if they aren't on your sheet.
- **Features:** Fighters have Second Wind (heal once per short rest); Rogues have
  Sneak Attack (extra damage with finesse or ranged weapons).
- **Rests:** a short rest restores some hit points and Second Wind; a long rest restores
  everything.

The rules are original but follow familiar tabletop conventions. To change them, edit
`rules.js` (the numbers and spell lists) or `engine.js` (how actions are resolved).

## The secret outline

Before a new adventure begins, the Game Master writes a hidden outline: what is really
going on, who is involved and what they hide, where the clues are, what happens if you
do nothing, and how it might end. It is sent to the Game Master every turn (never shown
in the story), so mysteries stay consistent. During play the Game Master also notes new
facts it invents in a hidden notebook.

Adventures started before this feature can get one from *Settings → Prepare one from the
story so far*: the Game Master reads the story and works out a truth that fits it.
Settings also has a spoiler-protected *Show it* for when you're stuck or finished.

## How it works

| File | What it does |
|---|---|
| `index.html`, `styles.css` | The standalone page and its look (the stylesheet is shared) |
| `app.js` | Standalone version: screens, saving, undo, import/export |
| `gm.js` | Standalone version: talks to Claude through the API, with streaming |
| `claude.html`, `claude-app.js` | The Claude-page version: asks Claude through your Claude account, saves to the page's database |
| `prompt.js` | Shared: the Game Master's instructions and the dice and character-sheet tools |
| `ui.js` | Shared: how the story, dice rolls and character sheet are drawn |
| `rules.js` | The rules: classes, skills, weapons, spells, features, fair dice (using the browser's cryptographic random numbers) |
| `engine.js` | Carries out the Game Master's actions: attacks, enemy attacks, checks, spells, rests |
| `storage.js` | Saves campaigns in the browser (IndexedDB) |
| `vendor/anthropic-sdk.js` | The official Anthropic JavaScript SDK, bundled into one file |

To change how the Game Master behaves (tone, content limits, how often to roll),
edit `systemPrompt()` in `prompt.js`. It applies to both versions.

To update the bundled SDK: `cd tools && npm install && npm run vendor`.
