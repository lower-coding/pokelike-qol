// ==UserScript==
// @name         Pokelike QoL
// @namespace    pokelike-qol-mod
// @version      0.6.0
// @description  Single-player quality-of-life tweaks for pokelike.xyz. Does nothing on Ranked or in Soul Link.
// @match        https://pokelike.xyz/*
// @match        https://www.pokelike.xyz/*
// @exclude      https://pokelike.xyz/ranked*
// @exclude      https://www.pokelike.xyz/ranked*
// @run-at       document-idle
// @noframes
// @grant        none
// @homepageURL  https://github.com/lower-coding/pokelike-qol
// @updateURL    https://github.com/lower-coding/pokelike-qol/raw/main/pokelike-qol.user.js
// @downloadURL  https://github.com/lower-coding/pokelike-qol/raw/main/pokelike-qol.user.js
// ==/UserScript==

(function () {
  'use strict';

  // Everything below runs inside the page itself (not the userscript sandbox),
  // so it can see the game's global functions and its top-level `state`.
  function pageMain() {
    'use strict';
    if (window.__PKQOL__) return;
    const VERSION = '0.6.0';

    // ---------------------------------------------------------------- guards
    // Ranked is its own page (/ranked) running the same bundle with this flag.
    // It can also be embedded in an iframe; @noframes + this check cover both.
    const onRankedPage = () =>
      window.PK_RANKED_SITE === true ||
      /^\/ranked/.test(location.pathname) ||
      window.parent !== window;
    if (onRankedPage()) return;

    const call = (name, ...args) => {
      try { return typeof window[name] === 'function' ? window[name](...args) : undefined; }
      catch (e) { return undefined; }
    };
    // The game's run state is a top-level `let state` in its bundle: reachable
    // by name from this page script, but not as window.state.
    const run = () => { try { return state; } catch (e) { return null; } }; // eslint-disable-line no-undef
    // Soul Link is the online co-op mode; every feature stays out of it.
    const inSoulLink = () => call('_stateIsSoulLink') === true;
    const singlePlayer = () => {
      const s = run();
      return !onRankedPage() && !inSoulLink() && !(s && s.rankedMode);
    };

    // -------------------------------------------------------------- settings
    const SETTINGS_KEY = 'pkqol_settings';
    const loadSettings = () => {
      try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') || {}; }
      catch (e) { return {}; }
    };
    const settings = loadSettings();
    const saveSettings = () => {
      try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) {}
    };

    // ------------------------------------------------------------- wrapping
    // wrap('saveRun', (orig, ...args) => { ...; return orig(...args); })
    // Replaces a global game function; the game's own calls go through it too.
    const wrapped = {};
    function wrap(name, fn) {
      const orig = window[name];
      if (typeof orig !== 'function') {
        console.warn('[pkqol] cannot wrap missing function', name);
        return false;
      }
      wrapped[name] = orig;
      window[name] = function (...args) { return fn.call(this, orig.bind(this), ...args); };
      return true;
    }

    // --------------------------------------------------------------- helpers
    const isShown = (el) => !!el && getComputedStyle(el).display !== 'none';
    const activeScreen = () => {
      const el = [...document.querySelectorAll('[id$="-screen"]')].find(isShown);
      return el ? el.id : null;
    };
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const speciesName = (m) => call('tSpecies', m.name) || m.name || '?';
    const spriteOf = (m) => m.spriteUrl || ('img/sprites/pokemon/' + (m.speciesId != null ? m.speciesId : m.id) + '.png');

    // Our own confirm dialog, so it works whatever the game's settings are.
    // sticky: only the two buttons answer (no Escape, no tap outside), and
    // "yes" is the safe choice that gets focus.
    function confirmBox(title, desc, yes, no, sticky) {
      document.getElementById('pkqol-confirm')?.remove();
      return new Promise((resolve) => {
        const o = document.createElement('div');
        o.id = 'pkqol-confirm';
        o.innerHTML = '<div class="box"><div class="t"></div><div class="d"></div>' +
          '<div class="b"><button type="button" class="no"></button><button type="button" class="yes"></button></div></div>';
        o.querySelector('.t').textContent = title;
        o.querySelector('.d').textContent = desc || '';
        o.querySelector('.yes').textContent = yes || 'Yes';
        o.querySelector('.no').textContent = no || 'Cancel';
        const done = (v) => { o.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
        // Keep the game's keyboard shortcuts (e.g. Space) from firing underneath.
        const onKey = (e) => {
          e.stopImmediatePropagation();
          if (e.key === 'Escape' && !sticky) done(false);
          else if (e.key === 'Enter') done(true);
        };
        o.addEventListener('click', (e) => { if (e.target === o && !sticky) done(false); });
        o.querySelector('.yes').onclick = () => done(true);
        o.querySelector('.no').onclick = () => done(false);
        document.addEventListener('keydown', onKey, true);
        document.body.appendChild(o);
        // Focus the safe choice, so a stray Space press does no harm.
        o.querySelector(sticky ? '.yes' : '.no').focus();
      });
    }

    // ------------------------------------------------------------- features
    // Each feature: { id, name, desc, default, init(api), action? }
    //   init runs once at load; handlers check on(id) each time, so toggles
    //   take effect immediately.
    //   action -> buttons in the panel instead of a toggle.
    const features = [];
    const api = { wrap, call, run, singlePlayer, inSoulLink, settings, saveSettings, confirmBox };
    const byId = (id) => features.find((f) => f.id === id);
    const on = (id) => {
      const f = byId(id);
      return !!f && (id in settings ? !!settings[id] : !!f.default);
    };

    // Shared hook around map node clicks (used by undo and previews).
    const beforeNodeClick = [];
    let inRealClick = 0;
    async function runBeforeNodeClick(node) {
      for (const fn of beforeNodeClick) {
        try { await fn(node); } catch (e) { console.warn('[pkqol] before node click', e); }
      }
    }
    function hookNodeClicks() {
      wrap('onNodeClick', async (orig, node, ...rest) => {
        await runBeforeNodeClick(node);
        inRealClick++;
        try { return await orig(node, ...rest); } finally { inRealClick--; }
      });
      // Battle Tower and Challenge runs click through onEndlessNodeClick, which
      // hands every node to onNodeClick (hooked above) except the map's boss.
      // Give the boss the same "before" hooks.
      wrap('onEndlessNodeClick', async (orig, node, ...rest) => {
        try {
          if (node && node.accessible && node.type === NODE_TYPES.BOSS && !node.subBoss) { // eslint-disable-line no-undef
            await runBeforeNodeClick(node);
          }
        } catch (e) { /* NODE_TYPES not reachable: skip */ }
        return orig(node, ...rest);
      });
    }

    // ===== 1. Confirm "Keep team as-is" ====================================
    // The swap screen's skip button (#btn-cancel-swap) also answers to Space,
    // which makes it easy to lose a legendary by accident.
    features.push({
      id: 'confirmKeepTeam',
      name: 'Confirm "Keep team as-is"',
      desc: 'Ask before letting a legendary, shiny or other special Pokémon go.',
      default: true,
      init() {
        document.addEventListener('click', async (e) => {
          const btn = e.target && e.target.closest && e.target.closest('#btn-cancel-swap');
          if (!btn || !on('confirmKeepTeam') || !singlePlayer()) return;
          if (btn.dataset.pkqolOk) { delete btn.dataset.pkqolOk; return; }
          if (!isShown(document.getElementById('swap-screen'))) return;
          const incoming = document.getElementById('swap-incoming');
          const card = incoming && incoming.querySelector('.poke-card');
          if (!card) return; // e.g. the trade type picker reuses this button
          const red = btn.classList.contains('btn-flee-red'); // legendary or shiny
          const special = red || incoming.classList.contains('swap-event');
          if (!special && !on('confirmKeepTeamAlways')) return;
          // The game's own "Misclick protection" setting already asks here.
          if (red && call('misclickProtectionOn') === true) return;
          e.preventDefault();
          e.stopImmediatePropagation();
          const nameEl = card.querySelector('[class*="name"]');
          const name = (nameEl && nameEl.textContent.trim()) || 'this Pokémon';
          const ok = await confirmBox(
            'Let ' + name + ' go?',
            (red ? 'It is a legendary or shiny Pokémon. ' : '') + 'Your team stays as it is and you will not get it.',
            'Keep team', 'Go back');
          if (ok) { btn.dataset.pkqolOk = '1'; btn.click(); }
        }, true);
      },
    });
    features.push({
      id: 'confirmKeepTeamAlways',
      name: '…for every Pokémon',
      desc: 'Also ask when skipping ordinary Pokémon.',
      default: false,
      sub: true,
    });

    // ===== 2. Undo map move =================================================
    // Before each node click we keep a copy of the saved run. Undo puts it
    // back and reloads into the map, as if the node was never picked. The
    // game's RNG lives in the save, so the same node gives the same result.
    const UNDO_KEY = 'pkqol_undo';
    const AUTO_KEY = 'pkqol_autocontinue';
    const ENDLESS_KEY = 'poke_endless_state'; // the game's slot for Tower/Challenge map progress
    const UNDO_MAX = 5;
    const UNDO_SCREENS = new Set(['map-screen', 'battle-screen', 'catch-screen', 'item-screen', 'gift-screen',
      'passive-screen', 'swap-screen', 'trade-screen', 'shiny-screen', 'badge-screen', 'stat-buff-screen',
      'elite-prep-screen', 'gameover-screen', 'transition-screen']);
    const readUndo = () => {
      try { const u = JSON.parse(localStorage.getItem(UNDO_KEY) || '[]'); return Array.isArray(u) ? u : []; }
      catch (e) { return []; }
    };
    const writeUndo = (u) => {
      for (;;) {
        try { localStorage.setItem(UNDO_KEY, JSON.stringify(u)); return; }
        catch (e) { if (!u.length) return; u.shift(); } // storage full: drop the oldest
      }
    };
    const NODE_LABEL = { battle: 'wild battle', trainer: 'trainer', catch: 'catch', item: 'item', trade: 'trade',
      pokecenter: 'Pokémon Center', pokemart: 'Poké Mart', question: '? tile', legendary: 'legendary',
      move_tutor: 'move tutor', boss: 'boss' };

    function takeUndoSnapshot(node) {
      const s = run();
      if (!on('undo') || !singlePlayer() || !s || !node || !node.accessible || node.visited) return;
      if (s._finished) return;
      // Continue re-enters an unfinished node through onNodeClick; that is not a new pick.
      if (s.currentNode && s.currentNode.id === node.id) return;
      try { if (_nodeClickBusy) return; } catch (e) {} // eslint-disable-line no-undef
      let key;
      try { key = RUN_SLOT_KEY; } catch (e) { return; } // eslint-disable-line no-undef
      call('saveRun');
      const data = call('runSlotGet', key);
      if (!data) return;
      // Battle Tower and Challenge runs keep their map position in a second save slot.
      let endless = null;
      if (s.isEndlessMode) {
        call('saveEndlessState');
        endless = call('runSlotGet', ENDLESS_KEY) || null;
        if (!endless) return;
      }
      let u = readUndo().filter((x) => x.runSeed === s.runSeed);
      if (u.length && u[u.length - 1].data === data && u[u.length - 1].endless === endless) return; // double click
      u.push({ key, data, endless, runSeed: s.runSeed, map: s.currentMap, type: node.type, at: Date.now() });
      if (u.length > UNDO_MAX) u = u.slice(-UNDO_MAX);
      writeUndo(u);
    }

    function undoTop() {
      const s = run();
      const u = readUndo();
      const top = u[u.length - 1];
      return top && s && top.runSeed === s.runSeed ? top : null;
    }

    async function doUndo() {
      const top = undoTop();
      if (!top) return;
      const label = NODE_LABEL[top.type] || 'node';
      const ok = await confirmBox('Undo last move?',
        'Go back to the map before you picked the ' + label + '. Everything since then is undone.',
        'Undo', 'Cancel');
      if (!ok) return;
      const u = readUndo();
      u.pop();
      writeUndo(u);
      call('runSlotSet', top.key, top.data);
      if (top.endless) call('runSlotSet', ENDLESS_KEY, top.endless);
      // Put it back again after the reload too, in case the game saves on exit.
      try {
        localStorage.setItem(AUTO_KEY, JSON.stringify({ key: top.key, data: top.data, endless: top.endless || null }));
      } catch (e) {}
      location.reload();
    }

    // After an undo reload: restore the run and press the game's own Continue.
    function finishUndoAfterReload() {
      let pending;
      try { pending = JSON.parse(localStorage.getItem(AUTO_KEY) || 'null'); } catch (e) {}
      localStorage.removeItem(AUTO_KEY);
      if (!pending || !pending.key || !pending.data) return;
      call('runSlotSet', pending.key, pending.data);
      if (pending.endless) call('runSlotSet', ENDLESS_KEY, pending.endless);
      call('applyContinueButtons');
      const t0 = Date.now();
      const tryContinue = () => {
        const b = ['btn-continue-run', 'btn-continue-challenge', 'btn-continue-endless']
          .map((id) => document.getElementById(id)).find(isShown);
        if (b) { b.click(); return; }
        if (Date.now() - t0 < 6000) setTimeout(tryContinue, 200);
      };
      setTimeout(tryContinue, 200);
    }

    features.push({
      id: 'undo',
      name: 'Undo map move',
      desc: 'An Undo button takes you back to the map before your last pick. Keeps the last ' + UNDO_MAX + ' moves.',
      default: true,
      init() {
        beforeNodeClick.push(takeUndoSnapshot);
        const b = document.createElement('button');
        b.id = 'pkqol-undo';
        b.type = 'button';
        b.textContent = '↶ Undo';
        b.onclick = doUndo;
        document.body.appendChild(b);
        setInterval(() => {
          const show = on('undo') && singlePlayer() && UNDO_SCREENS.has(activeScreen()) && !!undoTop();
          b.style.display = show ? '' : 'none';
        }, 700);
        finishUndoAfterReload();
      },
    });

    // ===== 3. Preview wild & trainer teams on the map ======================
    // A node's enemies are rolled from the run's RNG when you click it, and in
    // single player nothing reseeds it first. So we can run the game's own node
    // code in a sandbox (screens and battle start stubbed out), read the enemy
    // team it builds, and put the RNG back. Clicking the node then rolls the
    // same team.
    const PREVIEW_FNS = { battle: 'doBattleNode', trainer: 'doTrainerNode' };
    const previewCache = new Map();
    let previewBusy = null;
    let previewBroken = false;
    let zombies = 0; // dry runs that timed out and may still be running

    // Tower/Challenge runs keep their map position in the top-level `endlessState`.
    const endlessOf = (s) => {
      if (!s || !s.isEndlessMode) return null;
      try { return endlessState || null; } catch (e) { return null; } // eslint-disable-line no-undef
    };
    // Put `obj` back to the JSON it had in `beforeJson`, key by key.
    function restoreObject(obj, beforeJson) {
      if (JSON.stringify(obj) === beforeJson) return;
      const old = JSON.parse(beforeJson);
      for (const k of new Set([...Object.keys(old), ...Object.keys(obj)])) {
        if (JSON.stringify(old[k]) !== JSON.stringify(obj[k])) {
          if (k in old) obj[k] = old[k]; else delete obj[k];
        }
      }
    }

    async function dryRun(node) {
      const fnName = PREVIEW_FNS[node.type];
      const s = run();
      if (!fnName || !s) return null;
      const seed = call('getRngSeed');
      const before = JSON.stringify(s);
      const es = endlessOf(s);
      const esBefore = es && JSON.stringify(es);
      const saved = {};
      const STUBS = ['runBattleScreen', 'showScreen', 'showMapScreen', 'advanceFromNode', 'showGameOver'];
      let result = null;
      let finish;
      const settled = new Promise((r) => { finish = r; });
      for (const n of STUBS) saved[n] = window[n];
      window.runBattleScreen = (enemies) => { result = enemies; finish('captured'); return new Promise(() => {}); };
      window.showScreen = () => {};
      window.showMapScreen = () => finish('exit');
      window.advanceFromNode = () => {};
      window.showGameOver = () => {};
      let outcome;
      try {
        Promise.resolve(window[fnName](node)).catch(() => finish('error'));
        outcome = await Promise.race([settled, new Promise((r) => setTimeout(() => r('timeout'), 15000))]);
      } finally {
        for (const n of STUBS) window[n] = saved[n];
        if (typeof seed === 'number') call('seedRng', seed);
      }
      if (outcome === 'timeout') { zombies++; previewBroken = true; }
      // Undo anything the dry run changed in the run state (and in a Tower or
      // Challenge run's map-progress state).
      restoreObject(s, before);
      if (es) restoreObject(es, esBefore);
      if (!Array.isArray(result)) return null;
      return result.map((m) => ({
        name: speciesName(m), level: m.level, sprite: spriteOf(m), shiny: !!m.isShiny,
      }));
    }

    function drawPreview(nodeId, team) {
      const g = document.querySelector('#map-screen g.map-node[data-node-id="' + nodeId + '"]');
      const host = g && g.parentNode;
      if (!host) return;
      host.querySelector(':scope > .pkqol-prev')?.remove();
      if (!team || !team.length) return;
      const NS = 'http://www.w3.org/2000/svg';
      const size = 34;
      const w = team.length * size + 6;
      const y = -28 - size - 12;
      const pg = document.createElementNS(NS, 'g');
      pg.setAttribute('class', 'pkqol-prev');
      const bg = document.createElementNS(NS, 'rect');
      bg.setAttribute('x', String(-w / 2)); bg.setAttribute('y', String(y));
      bg.setAttribute('width', String(w)); bg.setAttribute('height', String(size + 13));
      bg.setAttribute('rx', '5'); bg.setAttribute('class', 'pkqol-prev-bg');
      pg.appendChild(bg);
      team.forEach((m, i) => {
        // Sprites are 96x96 with wide empty borders: show only the middle 56px.
        const box = document.createElementNS(NS, 'svg');
        box.setAttribute('x', String(-w / 2 + 3 + i * size)); box.setAttribute('y', String(y + 1));
        box.setAttribute('width', String(size)); box.setAttribute('height', String(size));
        box.setAttribute('viewBox', '20 20 56 56');
        const img = document.createElementNS(NS, 'image');
        img.setAttribute('href', m.sprite);
        img.setAttribute('width', '96'); img.setAttribute('height', '96');
        img.setAttribute('class', 'pkqol-prev-img');
        box.appendChild(img);
        pg.appendChild(box);
      });
      const levels = [...new Set(team.map((m) => m.level))];
      const txt = document.createElementNS(NS, 'text');
      txt.setAttribute('x', '0'); txt.setAttribute('y', String(y + size + 10));
      txt.setAttribute('text-anchor', 'middle'); txt.setAttribute('class', 'pkqol-prev-lv');
      txt.textContent = 'Lv ' + (levels.length === 1 ? levels[0] : Math.min(...levels) + '-' + Math.max(...levels));
      pg.appendChild(txt);
      const title = document.createElementNS(NS, 'title');
      title.textContent = team.map((m) => m.name + (m.shiny ? ' ★' : '') + ' Lv ' + m.level).join(', ');
      pg.appendChild(title);
      host.appendChild(pg);
    }

    let previewTimer = null;
    function schedulePreviews() {
      clearTimeout(previewTimer);
      previewTimer = setTimeout(() => { updatePreviews(); }, 60);
    }
    async function updatePreviews() {
      document.querySelectorAll('#map-screen .pkqol-prev').forEach((e) => e.remove());
      const s = run();
      if (!on('preview') || previewBroken || !singlePlayer() || !s || !s.map) return;
      if (previewBusy) return; // a later render will pick it up
      const nodes = Object.values(s.map.nodes || {})
        .filter((n) => n.accessible && !n.visited && PREVIEW_FNS[n.type]);
      let release;
      previewBusy = new Promise((r) => { release = r; });
      try {
        for (const n of nodes) {
          // Tower/Challenge maps all share currentMap 0: tell them apart by region and map.
          const es = endlessOf(s);
          const where = es ? 'e' + es.regionNumber + '.' + es.mapIndexInRegion : s.currentMap;
          const key = call('getRngSeed') + '|' + where + '|' + n.id;
          if (!previewCache.has(key)) previewCache.set(key, await dryRun(n));
          drawPreview(n.id, previewCache.get(key));
        }
      } catch (e) {
        console.warn('[pkqol] preview failed', e);
      } finally {
        previewBusy = null;
        release();
      }
    }

    features.push({
      id: 'preview',
      name: 'Show enemy teams on the map',
      desc: 'Shows the Pokémon and level of the wild battles and trainers you can pick next.',
      default: true,
      init() {
        // A node click waits for a running preview, so the two never mix.
        beforeNodeClick.unshift(async () => { while (previewBusy) await previewBusy; });
        wrap('renderMap', (orig, ...a) => { const r = orig(...a); schedulePreviews(); return r; });
        // If a timed-out dry run wakes up later, don't let it start a battle.
        wrap('runBattleScreen', (orig, ...a) =>
          (zombies > 0 && inRealClick === 0) ? new Promise(() => {}) : orig(...a));
      },
    });

    // ===== 5. Arrange your party before every battle =======================
    // runBattleScreen(enemies, isBoss, onWin, onLose, trainerSlug, ...) only
    // opens the game's "Prepare your team" screen for bosses. For the other
    // fights we open that same screen first, then start the battle as usual.
    features.push({
      id: 'prepAll',
      name: 'Arrange party before every battle',
      desc: 'Opens the "Prepare your team" screen before trainer battles too, not only bosses.',
      default: true,
      init() {
        wrap('runBattleScreen', (orig, enemies, isBoss, ...rest) => {
          const s = run();
          const trainer = rest[2] || null;
          const wanted = !isBoss && on('prepAll') && (trainer || on('prepAllWild')) &&
            inRealClick > 0 && singlePlayer() && s && !s.inEliteFourGauntlet &&
            Array.isArray(enemies) && enemies.length && typeof window.showElitePrepScreen === 'function';
          if (!wanted) return orig(enemies, isBoss, ...rest);
          return (async () => {
            let gen;
            try { gen = runGeneration; } catch (e) {} // eslint-disable-line no-undef
            const titleEl = document.getElementById('battle-title');
            await window.showElitePrepScreen({
              title: (titleEl && titleEl.textContent) || call('t', 'gameBattle.prepare') || 'Prepare your team',
              subtitle: call('t', 'gameBattle.prepare') || 'Prepare your team',
              nextBoss: { team: enemies, name: trainer },
              enemyTrainer: trainer,
            });
            // The run was reset or left while the prep screen was open.
            try { if (gen !== undefined && gen !== runGeneration) return undefined; } catch (e) {} // eslint-disable-line no-undef
            call('saveRun'); // keep the new order if the page reloads mid-fight
            return orig(enemies, isBoss, ...rest);
          })();
        });
      },
    });
    features.push({
      id: 'prepAllWild',
      name: '…and wild battles',
      desc: 'Also before wild Pokémon fights.',
      default: true,
      sub: true,
    });

    // ===== 6. Fainted Pokémon still level up ===============================
    // After a won battle the game calls applyLevelGain(team, items, extra, ...)
    // and only levels Pokémon with HP left, plus the slots in `extra` (the
    // ones that fought, or the whole team when the game grants shared EXP).
    // Passing every slot as `extra` lets fainted Pokémon level too; they stay
    // at 0 HP, only their level and max HP go up.
    features.push({
      id: 'faintedXp',
      name: 'Fainted Pokémon still level up',
      desc: 'After a won battle, Pokémon at 0 HP get their levels like the rest of the team.',
      default: true,
      init() {
        wrap('applyLevelGain', (orig, team, items, extra, ...rest) => {
          if (on('faintedXp') && singlePlayer() && Array.isArray(team)) {
            extra = new Set(team.map((_, i) => i));
          }
          return orig(team, items, extra, ...rest);
        });
      },
    });

    // ===== 7. Roar of Time for every run ===================================
    // The game keeps a copy of the run from the start of each map
    // (state.mapStartSnap). In Gen 4 runs with Dialga, showGameOver uses it
    // once per run to rewind that map (useRoarOfTime). This offers the same
    // rewind on any defeat. If Dialga's own power would fire, the game does
    // that first; our rewind never uses up Dialga's power.
    const ROAR_KEY = 'pkqol_roar'; // runSeeds that already used our rewind
    const roarUsedRuns = () => {
      try { const r = JSON.parse(localStorage.getItem(ROAR_KEY) || '[]'); return Array.isArray(r) ? r : []; }
      catch (e) { return []; }
    };
    const markRoarUsed = (seed) => {
      const r = roarUsedRuns().filter((x) => x !== seed);
      r.push(seed);
      try { localStorage.setItem(ROAR_KEY, JSON.stringify(r.slice(-20))); } catch (e) {}
    };
    function gameRoarWillFire(s) {
      return call('resetPowersActive') === true && call('resetPowerUsed', 'roar_of_time') === false &&
        !s._ckFailed && Array.isArray(s.team) && s.team.some((p) => p && p.speciesId === 483);
    }
    let roarAsking = false;

    features.push({
      id: 'roar',
      name: 'Roar of Time for every run',
      desc: 'When your team faints, offer to rewind to the start of the map, like Dialga\'s power. ' +
        'Works in any run, with or without Dialga. Once per run.',
      default: true,
      init() {
        wrap('showGameOver', async (orig, ...args) => {
          const s = run();
          const snap = s && s.mapStartSnap;
          if (roarAsking || !on('roar') || !singlePlayer() || !s || !snap || !snap.run || s._ckFailed ||
              gameRoarWillFire(s) || typeof window.useRoarOfTime !== 'function') {
            return orig(...args);
          }
          const unlimited = on('roarUnlimited');
          const seed = s.runSeed;
          if (!unlimited && roarUsedRuns().includes(seed)) return orig(...args);
          roarAsking = true;
          let ok;
          try {
            ok = await confirmBox('Your team fainted',
              'Roar of Time can rewind to the start of this map: the layout, your team and the dice rolls go back ' +
              'to how they were.' + (unlimited ? '' : ' You can do this once per run.'),
              'Rewind map', 'End run', true);
          } finally { roarAsking = false; }
          if (!ok) return orig(...args);
          const dialgaUsed = call('resetPowerUsed', 'roar_of_time') === true;
          if (!unlimited) markRoarUsed(seed);
          window.useRoarOfTime(); // replaces `state` with the copy and opens the map
          // Leave Dialga's own once-per-run power as it was.
          const now = run();
          if (now && now.resetPowersUsed && !dialgaUsed) {
            delete now.resetPowersUsed.roar_of_time;
            call('saveRun');
          }
          return undefined;
        });
      },
    });
    features.push({
      id: 'roarUnlimited',
      name: '…as often as you like',
      desc: 'Remove the once-per-run limit.',
      default: false,
      sub: true,
    });

    // ===== 4. Reveal trade offers ===========================================
    // The three mystery Pokémon are rolled before the offer screen shows, so
    // we just label each card with what it really is.
    features.push({
      id: 'tradeReveal',
      name: 'Reveal trade offers',
      desc: 'Shows which Pokémon each mystery trade card really is.',
      default: true,
      init() {
        wrap('showStoryTradeOffers', (orig, node, idx, offers, ...rest) => {
          const r = orig(node, idx, offers, ...rest);
          if (!on('tradeReveal') || !singlePlayer() || !Array.isArray(offers)) return r;
          try {
            const cards = document.querySelectorAll('#trade-choices .trade-mystery-card');
            cards.forEach((card, i) => {
              const m = offers[i];
              const mark = card.querySelector('.trade-unknown-mark');
              if (!m || !mark) return;
              const shiny = m.isShiny || m._tradeShiny;
              const box = document.createElement('div');
              box.className = 'pkqol-trade';
              box.innerHTML = '<div class="sp"><img alt="" src="' + esc(spriteOf(m)) + '"></div>' +
                '<div class="n">' + esc(speciesName(m)) + (shiny ? ' ★' : '') + '</div>' +
                '<div class="ty">' + esc((m.types || []).map((t) => call('tType', t) || t).join(' / ')) + '</div>';
              mark.replaceWith(box);
            });
          } catch (e) { console.warn('[pkqol] trade reveal failed', e); }
          return r;
        });
      },
    });

    // ===== Save backup ======================================================
    // Download / restore every pokelike key in localStorage. Handy for moving
    // progress between browsers (e.g. Chrome -> Firefox).
    const BACKUP_SKIP = /^pkqol_/;
    features.push({
      id: 'backup',
      name: 'Save backup',
      desc: 'Download your local save as a file, or restore one. Restoring replaces your current progress on this browser.',
      action: [
        {
          label: 'Download backup',
          run() {
            const data = {};
            for (let i = 0; i < localStorage.length; i++) {
              const k = localStorage.key(i);
              if (!BACKUP_SKIP.test(k)) data[k] = localStorage.getItem(k);
            }
            const blob = new Blob(
              [JSON.stringify({ pkqolBackup: 1, at: new Date().toISOString(), data })],
              { type: 'application/json' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = 'pokelike-backup-' + new Date().toISOString().slice(0, 10) + '.json';
            document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(a.href), 5000);
          },
        },
        {
          label: 'Restore backup…',
          run() {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = 'application/json,.json';
            input.onchange = async () => {
              const file = input.files && input.files[0];
              if (!file) return;
              let parsed;
              try { parsed = JSON.parse(await file.text()); } catch (e) { alert('That file is not a Pokelike backup.'); return; }
              if (!parsed || parsed.pkqolBackup !== 1 || typeof parsed.data !== 'object') {
                alert('That file is not a Pokelike backup.'); return;
              }
              const n = Object.keys(parsed.data).length;
              const ok = await confirmBox('Restore this backup?',
                'Replaces the progress on this browser with the backup from ' + (parsed.at || 'an unknown date') +
                ' (' + n + ' entries). If you are logged in, the cloud save may sync over it afterwards.',
                'Restore', 'Cancel');
              if (!ok) return;
              for (const [k, v] of Object.entries(parsed.data)) {
                if (!BACKUP_SKIP.test(k) && typeof v === 'string') localStorage.setItem(k, v);
              }
              location.reload();
            };
            input.click();
          },
        },
      ],
    });

    // ----------------------------------------------------------------- panel
    const css = `
      #pkqol-btn,#pkqol-undo{position:fixed;bottom:max(8px,env(safe-area-inset-bottom));z-index:2147483000;
        font:10px 'Press Start 2P',monospace;padding:7px 8px;border-radius:8px;border:1px solid #38d6e6;
        background:rgba(10,14,24,.8);color:#38d6e6;cursor:pointer}
      #pkqol-btn{left:max(8px,env(safe-area-inset-left));opacity:.7}
      #pkqol-btn:hover{opacity:1}
      #pkqol-undo{left:calc(max(8px,env(safe-area-inset-left)) + 52px);border-color:#ffcf4a;color:#ffcf4a}
      #pkqol-panel{position:fixed;left:8px;right:8px;bottom:max(48px,calc(env(safe-area-inset-bottom) + 48px));max-width:420px;
        max-height:70vh;overflow:auto;z-index:2147483001;background:#0e1424;color:#e8eefc;border:1px solid #2c3a5e;
        border-radius:12px;padding:12px;font:14px system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.5);display:none}
      #pkqol-panel.open{display:block}
      #pkqol-panel h2{margin:0 0 8px;font:12px 'Press Start 2P',monospace;color:#38d6e6}
      #pkqol-panel .f{padding:8px 0;border-top:1px solid #1d2742}
      #pkqol-panel .f.sub{border-top:0;padding-top:0;padding-left:26px}
      #pkqol-panel .f label{display:flex;gap:8px;align-items:center;font-weight:600}
      #pkqol-panel .d{opacity:.75;font-size:12px;margin:4px 0 6px}
      #pkqol-panel button.a{margin:2px 6px 2px 0;padding:6px 10px;border-radius:8px;border:0;background:#38d6e6;color:#04121a;font-weight:700}
      #pkqol-panel .note{font-size:11px;opacity:.6;margin-top:8px}
      #pkqol-confirm{position:fixed;inset:0;z-index:2147483600;background:rgba(0,0,0,.6);display:flex;
        align-items:center;justify-content:center;padding:16px}
      #pkqol-confirm .box{background:#0e1424;color:#e8eefc;border:2px solid #38d6e6;border-radius:12px;padding:16px;
        max-width:360px;width:100%;font:14px system-ui,sans-serif}
      #pkqol-confirm .t{font:12px/1.5 'Press Start 2P',monospace;color:#ffcf4a;margin-bottom:8px}
      #pkqol-confirm .d{opacity:.85;margin-bottom:14px;line-height:1.4}
      #pkqol-confirm .b{display:flex;gap:8px;justify-content:flex-end}
      #pkqol-confirm button{padding:9px 14px;border-radius:8px;border:0;font-weight:700;font-size:14px}
      #pkqol-confirm .yes{background:#ff7a7a;color:#1a0606}
      #pkqol-confirm .no{background:#38d6e6;color:#04121a}
      .pkqol-prev{pointer-events:none}
      .pkqol-prev-bg{fill:rgba(10,14,24,.78);stroke:#38d6e6;stroke-width:1}
      .pkqol-prev-img{image-rendering:pixelated}
      .pkqol-prev-lv{fill:#fff;font:7px 'Press Start 2P',monospace}
      .pkqol-trade{display:flex;flex-direction:column;align-items:center;gap:2px}
      .pkqol-trade .sp{width:60px;height:60px;overflow:hidden;display:flex;align-items:center;justify-content:center}
      .pkqol-trade img{width:96px;height:96px;flex:none;image-rendering:pixelated}
      .pkqol-trade .n{font-size:10px;font-weight:bold}
      .pkqol-trade .ty{font-size:8px;opacity:.75}`;

    function buildPanel() {
      const style = document.createElement('style');
      style.textContent = css;
      document.head.appendChild(style);

      const btn = document.createElement('button');
      btn.id = 'pkqol-btn';
      btn.type = 'button';
      btn.textContent = 'QoL';
      const panel = document.createElement('div');
      panel.id = 'pkqol-panel';
      panel.innerHTML = '<h2>Pokelike QoL</h2>';

      for (const f of features) {
        const row = document.createElement('div');
        row.className = 'f' + (f.sub ? ' sub' : '');
        if (f.action) {
          row.innerHTML = '<label></label><div class="d"></div>';
          row.querySelector('label').textContent = f.name;
          row.querySelector('.d').textContent = f.desc;
          for (const a of f.action) {
            const b = document.createElement('button');
            b.className = 'a'; b.type = 'button'; b.textContent = a.label;
            b.onclick = () => a.run(api);
            row.appendChild(b);
          }
        } else {
          row.innerHTML = '<label><input type="checkbox"><span></span></label><div class="d"></div>';
          const cb = row.querySelector('input');
          cb.checked = on(f.id);
          row.querySelector('span').textContent = f.name;
          row.querySelector('.d').textContent = f.desc;
          cb.onchange = () => {
            settings[f.id] = cb.checked;
            saveSettings();
            if (f.id === 'preview') schedulePreviews();
          };
        }
        panel.appendChild(row);
      }
      const note = document.createElement('div');
      note.className = 'note';
      note.textContent = 'v' + VERSION + ' · Off on Ranked and in Soul Link runs.';
      panel.appendChild(note);

      btn.onclick = () => panel.classList.toggle('open');
      document.body.append(btn, panel);
    }

    // ------------------------------------------------------------------ boot
    window.__PKQOL__ = { version: VERSION, features, settings, wrapped, api };
    buildPanel();
    hookNodeClicks();
    for (const f of features) {
      if (typeof f.init !== 'function') continue;
      try { f.init(api); } catch (e) { console.warn('[pkqol] feature failed:', f.id, e); }
    }
    // The map may already be on screen if the script loaded late.
    if (activeScreen() === 'map-screen') schedulePreviews();
    console.info('[pkqol] loaded v' + VERSION);
  }

  const s = document.createElement('script');
  s.textContent = '(' + pageMain.toString() + ')();';
  (document.head || document.documentElement).appendChild(s);
  s.remove();
})();
