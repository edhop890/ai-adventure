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

## Using OpenRouter instead

The standalone version can also use [OpenRouter](https://openrouter.ai), which gives one key
for many AI models (Claude, GPT, Gemini, DeepSeek, Llama and others).

1. Create a key at openrouter.ai/keys, buy some credit, and give the key a credit limit.
2. In **Settings**, choose *OpenRouter*, paste the key, and pick a model. The list is
   fetched live from OpenRouter and shows only models that can use tools, which the game's
   dice, hit points and spells depend on. The price of each model is shown.
3. The cost counter uses the actual cost OpenRouter reports.

You can switch between Anthropic and OpenRouter, or between models, in the middle of an
adventure: the story is saved in one format either way.

Honest caveats: a model's tool use and storytelling vary a lot. Small or cheap models may
forget to roll, invent results, or lose track of a mystery. Claude models through OpenRouter
play as they do directly, and are cached to save money on long adventures; other models may
or may not be cached, depending on the provider.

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

## Regenerating a turn

Under the latest reply, **↻ Regenerate** asks the Game Master to write that turn again, with
the same action from you. The ◀ ▶ arrows flip between the versions, and you carry on from
whichever one is showing. Each version keeps its own results: hit points, spell slots, items
and the Game Master's secret notes follow the version you choose.

- Regenerating rolls the dice again. A version whose dice were rolled again is marked
  *dice re-rolled*.
- Only the latest turn can be regenerated. Once you send your next action, the choice is
  fixed and the other versions are dropped.
- Undo removes the latest turn with all its versions.
- Each regeneration costs another turn of usage. Up to 10 versions are kept.

## Names

AI models tend to reuse the same few fantasy names (Elara, Aldric, the Whispering Woods). So
each world has a **naming style**: Anglo-Saxon, Welsh, Gaelic, Norse, Slavic, Roman, Greek,
Mediterranean, Ancient Near East, Egyptian, Arabic, Persian, Steppe, Indian, Chinese, Japanese
and more. Choose one on the new-adventure form, or let the Game Master choose one to suit the
world when it writes the secret outline. You can change it later in Settings.

Every turn, the game draws a few names at random in that style and hands them to the Game
Master to use for new people and places. People's names are real historical names; place
names are made up by the code to sound like the culture's real places. The Game Master is
also told to avoid the worst clichés, and to invent the world's gods in the same style.

The name lists come from the name bases of
[Azgaar's Fantasy Map Generator](https://github.com/Azgaar/Fantasy-Map-Generator), used under
its MIT licence (reproduced in `names-data.js`).

## The character sheet and the handbook

On a wide screen the character sheet sits beside the story. On a narrow screen (a phone,
or the Claude side panel), tap **📜 Character** in the top bar to slide it in.

**📖 Handbook** shows the Player's Handbook: every rule the game uses, with tables for
abilities, skills, weapons, spells, classes and enemies. It is built from the same code that
runs the rules, so it always matches the game. In the standalone version it opens in a new
tab (`handbook.html`, which can also be printed); in the Claude page it opens as a panel.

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
  everything, luck points included.

The rules are original but follow familiar tabletop conventions. To change them, edit
`rules.js` (the numbers and spell lists) or `engine.js` (how actions are resolved).

## Solo play: difficulty, starting level and luck

You adventure alone, so the game is tuned for one hero. When you start an adventure you choose:

- **Difficulty**, which you can change later in Settings:

  | Difficulty | Enemies | Luck points | At 0 hit points |
  |---|---|---|---|
  | Gentle | weaker and fewer | 4 | defeated, not dead |
  | Standard | cut down for one hero | 3 | defeated, not dead |
  | Hard | full strength, as for a party | 2 | dying, and may die |

- **Starting level**, from 1 to 5 (3 is recommended). The Game Master is told not to make
  enemies tougher because you started higher; it only raises them as you gain levels
  beyond your starting level, and never badly outnumbers you. Enemies can flee,
  surrender or be talked round, and many fights can be avoided.

**Luck points:** press **🍀 Luck** by the Send button before sending, and your next roll is
tilted one step your way (normal becomes advantage, or an enemy's attack on you gets
disadvantage). The app counts the points; they come back after a long rest.

**Defeated, not dead:** on Gentle and Standard, dropping to 0 hit points loses the fight
but doesn't kill you. You wake captured, robbed, left for dead or rescued, and the defeat
costs you something real.

The enemy numbers for each difficulty are in `rules.js` (`ENEMY_GUIDE`) and in the
Player's Handbook.

## Levels and milestone points

Levels come from milestone points, which the app counts (`progress.js`), so levelling doesn't depend
on the Game Master remembering or being generous. Completing a quest in the journal gives 3 points
automatically, and a failed quest 1 (each quest pays once). The Game Master can also reward one deed
a turn with `update_character` `milestone`: major (2 points) or notable (1), with a reason shown in the
story. It's told that a deed counts the same however it was done, so mercy and cleverness earn as much
as killing. Every 6 points make a level, up to level 10. The sheet shows progress to the next level.

What a level gives beyond hit points is in `levels.js`. At levels 4 and 8 the player chooses +2 to one
ability, +1 to two, or a Talent (Tough, Lucky, Keen-Eyed, Linguist, Field Medic, Rider, Well-Connected),
in a dialog opened from the sheet (`levelup.js`). The Game Master is told the choice once, in the next
turn's sheet, and narrates how the hero came by it. Fighters and Rangers gain Extra Attack at level 5.
Class Paths and features at the other levels are planned but not built yet.

## Companions

Up to two companions can join the hero: anyone who chooses to travel with the hero and share their
dangers, whether hired, rescued, befriended or simply invited (the player may ask; the character
may agree, refuse or bargain). The Game Master adds them to the sheet as soon as they join, picks a type (warrior,
archer, scout, healer, mage or beast) and runs them in fights; their numbers come from the type
and the hero's level (`companions.js`), so they help without outshining the hero. Enemies can
attack them, they can be knocked down, and they rest and heal with the hero. The handbook lists
each type's numbers and talent.

## The journal and the story so far

The **Journal** tab beside the character sheet holds the hero's quests, clues, people met and
promises. The Game Master fills it in with the `update_journal` tool, recording only what the hero
knows. People only heard of are marked as such, and when the clue list passes 60 the oldest clues
move to an "Older clues" archive instead of being dropped. You can add your own notes there too,
and the Game Master reads them.

The Game Master's replies are shown as the story, so the app keeps its own record of each turn's rolls
and changes (`mechanics.js`) and gives it to the Game Master with the player's next message, never in
its own replies. If the Game Master writes a record of journal changes instead of calling the tool,
the record is removed from the story, a notice says so, and the Game Master is reminded next turn.

When an adventure grows long, its oldest turns are written up as a chapter of 150 to 250 words
(`chapters.js`). From then on the Game Master gets the chapters, the journal and the newest turns
in full, so older events are condensed rather than forgotten, and long campaigns stop getting
more expensive with every turn. The full story stays in your save. The chapters can be read in the
journal under "The story so far".

## Conversations with a character

On both pages, a new game can be **a conversation with a character** instead of an adventure
(`chat.js`, `chat-ui.js`). The AI plays one character from a card (name, appearance, personality,
scenario, and optional first message, example dialogue and instructions), narrates the scene and plays
minor characters; the player is a persona (name, appearance, background). There are no dice: the AI has
only the journal (without places) and its secret notebook. Two original characters come with the app;
the player's own characters and saved personas are kept in a `_library` record beside their adventures
(on the Claude page) or in a `library` store in the browser's IndexedDB (standalone). `turn-kit.js` sets up
what each turn sends for either mode, for both of the standalone page's AI services.
Each chat keeps its own copy of the card. The content guidance is the same line as for adventures.

## The map of places

The **Map** tab draws the places the hero has visited or heard of, coloured by region, joined by the
routes between them, with the hero's current place ringed (`places.js`). The Game Master records
places with the same `update_journal` tool, and it's reminded of the hero's current place every turn.
A place inside another (an inn in a town) gives it as `within` and is drawn beside it. It's a diagram of connections, not a geographic map:
an AI can't keep exact distances and directions consistent enough to draw one.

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
| `openrouter.js` | Standalone version: talks to OpenRouter instead, translating to and from its format |
| `turn-error.js` | The error messages a turn can end with |
| `handbook.js`, `handbook.html` | The Player's Handbook, generated from the rules |
| `panels.js` | The character sheet drawer and the handbook panel |
| `scroll.js` | Where the story scrolls to: each new reply is shown from its start |
| `names.js`, `names-data.js` | Naming styles: picks people's names and makes up place names |
| `storage.js` | Saves campaigns in the browser (IndexedDB) |
| `vendor/anthropic-sdk.js` | The official Anthropic JavaScript SDK, bundled into one file |

To change how the Game Master behaves (tone, content limits, how often to roll),
edit `systemPrompt()` in `prompt.js`. It applies to both versions.

To update the bundled SDK: `cd tools && npm install && npm run vendor`.
