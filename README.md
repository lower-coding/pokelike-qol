# Pokelike QoL

A userscript with single-player quality-of-life tweaks for [pokelike.xyz](https://pokelike.xyz/).

It does nothing on online play:
- It never loads on `/ranked`, including when Ranked opens inside the main page.
- It checks for Soul Link runs and turns off gameplay features in them.
- Its settings live in their own `pkqol_settings` key, apart from the game's save.

Open the panel with the small **QoL** button in the bottom-left corner. Every feature has its own
toggle there, and changes apply right away.

## Features
- **Confirm "Keep team as-is"**: asks before you let a legendary, shiny or other special Pokémon go,
  whether you click the button or press Space. An extra toggle asks for every Pokémon.
  If the game's own *Misclick protection* setting is on, the game asks instead, so you never get two prompts.
- **Undo map move**: an **↶ Undo** button takes you back to the map before your last pick, even mid-battle
  or after a loss. Keeps the last 5 picks of the current run (in Tower and Challenge runs too). The game stores its dice rolls in the save,
  so picking the same node again gives the same result; pick a different one to change the outcome.
- **Show enemy teams on the map**: the wild battles and trainers you can pick next show their Pokémon and level
  above the node. "?" tiles stay hidden.
- **Arrange party before every battle**: opens the game's own "Choose Your Order" screen (the one bosses use)
  before trainer fights too, and before wild fights unless you turn that sub-option off. Drag to reorder, then **Fight!**
- **Fainted Pokémon still level up**: after a won battle, Pokémon at 0 HP gain levels like the rest of the team.
  They stay fainted; only their level and max HP go up.
- **Roar of Time for every run**: when your team faints, you can rewind to the start of the current map,
  like Dialga's power in Gen 4 runs, but in any run and without Dialga. The map, your team and the dice rolls
  go back to how they were when the map began. Once per run by default; the *…as often as you like* sub-option
  removes the limit. If Dialga's own power would save you, the game uses that first, and this rewind never
  uses up Dialga's power.
- **Reveal trade offers**: each mystery trade card shows the actual Pokémon, its sprite and types.
- **Save backup**: download your progress to a file or restore it.

All of this works in the single-player modes: Story, **Battle Tower** and **Challenge** runs. Tower and
Challenge runs keep their map progress in a second save slot, so Undo saves and restores that too, and
also covers the boss of each map. Enemy previews for those runs are computed per region and map.

Not covered: the Endless-style trade screen (the "release a Pokémon" screen used by some Endless modes).

**Install link:** https://github.com/lower-coding/pokelike-qol/raw/main/pokelike-qol.user.js

Open it with a userscript manager installed and it offers to install the script. The manager also checks
that link for new versions, so updates arrive on their own.

## Install on a PC
1. Install [Violentmonkey](https://violentmonkey.github.io/) or Tampermonkey.
2. Open the install link above and confirm.
3. Reload pokelike.xyz.

## Install on Android (as an app)
Chrome's installed web apps can't run extensions, so use Firefox for Android:

1. Install **Firefox** from the Play Store.
2. In Firefox, open *Menu → Extensions* and add **Violentmonkey**.
3. In Firefox, open the install link above and confirm the install.
4. Open https://pokelike.xyz. You should see the **QoL** button.
5. Add it to your home screen: *Menu → Add app to Home screen* (or *Install*).
   The script runs inside that home-screen app as well.

### Moving your progress from the Chrome app
Each browser keeps its own save, so a fresh Firefox starts empty. To move your progress:
- **If you use a Pokelike account:** log in on Firefox and the game's cloud save brings it across.
- **Without an account:** the export has to happen in Chrome, which can't run the mod. Ask for a one-off export bookmarklet. Then use *QoL → Save backup → Restore* in Firefox.

## Adding features
Features live in the `features` list in `pokelike-qol.user.js`. Game functions are global, so a
feature can wrap one:

```js
features.push({
  id: 'example', name: 'Example', desc: '…', default: false, gameplay: true,
  init(api) {
    api.wrap('saveRun', (orig, ...args) => {
      if (!api.singlePlayer()) return orig(...args);
      // …tweak…
      return orig(...args);
    });
  },
});
```
