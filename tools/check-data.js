// Compares WarlockArcade/Data.lua (written by tools/gen-data.js) with the DPS sim at the commit it came from
// (A.SIM_COMMIT), so that nothing the sim knows is dropped in silence:
//   - every field of every spell is either in Data.lua with the same value or in IGNORED below with the reason;
//   - the character, cast times, costs, ticks and Life Tap are what the sim's own engine does in a fight (not only what
//     its data says: Life Tap once began to cost Spirit health too, with no change in the data);
//   - every source of damage of the published results from 1% on has a row; DPS and stat weights are the sim's;
//   - no spell id or picture is missing (a "?" on the screen).
// Being behind the sim's newest pushed commit is only a warning. At the end the check breaks a copy of the data in the ways
// that went unnoticed before, and has to notice.
//   node tools/check-data.js [another Data.lua]     (sim folder: ../wow-forever-warlock-sim, or SIM_DIR; read only)
const fs = require('fs'), path = require('path'), vm = require('vm'), cp = require('child_process');
const { lua, lauxlib, lualib, to_luastring, to_jsstring } = require('fengari');
const ROOT = path.join(__dirname, '..'), SIM = process.env.SIM_DIR || path.join(ROOT, '..', 'wow-forever-warlock-sim');
const FILE = process.argv[2] || path.join(ROOT, 'WarlockArcade', 'Data.lua');

// Spell fields of the sim that Data.lua leaves out: why, and for which spells only (none = any spell)
const IGNORED = {
  rank: ['the games show no ranks: always the highest trainer rank'],
  lvl: ['how the number grew with your level; base / tickBase already hold it at 60'],
  patch: ['a note about where the number comes from'],
  range: ['no game has distances'], radius: ['no game has distances'],
  projectile: ['travel time: the sim itself has 0 by default'],
  talent: ['which talent teaches it; the talents have their own list'],
  aoe: ['every game deals its damage to one target'],
  effectSpell: ['the id of the hidden spell that does the damage'],
  threatMult: ['no game has threat'], threatPct: ['no game has threat', 'healthFunnel'],
  shards: ['no game counts Soul Shards per cast', 'shadowburn', 'soulFire'],
  bane: ['one Bane per target: the games cast only one Bane'], curse: ['one Curse per target: the games cast only one Curse'],
  drain: ['which talents raise it; the character has none'], noImprovedDrains: ['talents; the character has none'],
  noAgonizingFlames: ['talents; the character has none'],
  castOnSelf: ['which procs it can cause'], castNoTog: ['which procs it can cause'],
  leech: ['health it gives back: no game that casts it counts your health', 'siphonLife', 'drainLife', 'deathCoil'],
  selfDamage: ['health it costs you: no game that casts it counts your health', 'hellfire'],
  immolateBonusPct: ['the bonus on a burning target: in the spell\'s text; the games deal the plain hit', 'incinerate'],
  dotSpeedPct: ['DoTs ticking faster during Wrack: no game has both', 'wrack'], dotSpeedSpells: ['see dotSpeedPct', 'wrack'],
  havocPct: ['damage copied to a second target: in the spell\'s text', 'baneOfHavoc'],
  slowPct: ['movement: in the spell\'s text', 'curseOfExhaustion'],
  dmgTakenPct: ['compared below: A.CURSE_ELEMENTS_PCT', 'curseOfElements'],
  manaBase: ['compared below: A.CHARACTER.tapMana', 'lifeTap'],
  healthCost: ['compared below: A.CHARACTER.tapHealth (Health Funnel is only a name and a text here)', 'lifeTap', 'healthFunnel'],
  heal: ['Health Funnel is only a name and a text here', 'healthFunnel'], healTick: ['see heal', 'healthFunnel'], healthPerTick: ['see heal', 'healthFunnel'],
};
const SMALL = 1;            // percent of a build's damage: a source without a row below this is only listed
const TRINKET = /^trinket:/;   // the gear of the day: only listed

// ---- Data.lua as an object ----
function readData(file) {
  const L = lauxlib.luaL_newstate();
  lualib.luaL_openlibs(L);
  const src = 'local function data(...)\n' + fs.readFileSync(file, 'utf8') + `
end
local A = {}
data('WarlockArcade', A)
local function str(s) return '"' .. s:gsub('[%c"\\\\\\128-\\255]', function(c) return string.format('\\\\u%04x', c:byte()) end) .. '"' end
local function json(v)
  if type(v) == 'string' then return str(v) elseif type(v) ~= 'table' then return tostring(v) end
  local out = {}
  if #v > 0 or next(v) == nil then for i, x in ipairs(v) do out[i] = json(x) end; return '[' .. table.concat(out, ',') .. ']' end
  for k, x in pairs(v) do out[#out + 1] = str(k) .. ':' .. json(x) end
  return '{' .. table.concat(out, ',') .. '}'
end
return json(A)`;
  if (lauxlib.luaL_dostring(L, to_luastring(src))) throw new Error(to_jsstring(lua.lua_tostring(L, -1)));
  // (the bytes of the UTF-8 letters came through as one character each)
  return JSON.parse(to_jsstring(lua.lua_tostring(L, -1)), (k, v) => typeof v === 'string' ? Buffer.from(v, 'latin1').toString('utf8') : v);
}
const D = readData(FILE);

// ---- the sim at that commit, read from its git without touching its folder ----
const git = (...a) => cp.execFileSync('git', ['-C', SIM, ...a], { maxBuffer: 256 << 20, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
const skip = why => { console.log('!!!! SKIPPED !!!!  Data.lua was NOT compared with the sim: ' + why); process.exit(0); };
if (!fs.existsSync(path.join(SIM, '.git'))) skip('there is no sim folder at ' + path.resolve(SIM) + ' (SIM_DIR)');
const REF = D.SIM_COMMIT;
try { git('cat-file', '-e', REF + '^{commit}'); } catch (e) { console.log('FAIL: Data.lua is from commit ' + REF + ', which the sim does not have'); process.exit(1); }
const show = f => git('show', REF + ':' + f);
// the sim's own loader, with its files coming from git
const loader = { exports: {} };
vm.runInNewContext('(function(module, require) {' + show('tools/load-wl.js') + '\n})', {})(loader,
  m => m === 'fs' ? { readFileSync: f => show(f.replace(/\\/g, '/')) } : m === 'path' ? { join: (a, b) => a ? a + '/' + b : b } : require(m));
const WL = loader.exports.load('', ['data/tooltips.js', 'data/default-results.js']);

// ---- what the engine does: fights of a character without talents, demon or racial, one spell at a time ----
const CFG = JSON.parse(JSON.stringify(WL.DEFAULT_CONFIG)), RACE = WL.BASELINE_RACE || 'human';
const PLAY = ['shadowBolt', 'corruption', 'baneOfAgony', 'immolate'];
const engine = { ticks: {} };
{
  const blank = rotation => ({ key: 'blank', talents: {}, pet: null, rotation });
  const st = WL.computeStats(blank([]), RACE, CFG);
  engine.stats = st;
  engine.table = WL.buildSpellTable(blank([]), st, CFG);
  for (const k of PLAY) {
    const o = engine.ticks[k] = { dmg: [] };
    for (const seed of [1, 2, 3]) {
      const cfg = JSON.parse(JSON.stringify(CFG)); cfg.fight.seed = seed;
      const r = WL.simulateOnce(blank(k === 'shadowBolt' ? [k] : [k, 'shadowBolt']), RACE, cfg, { log: true, seed });
      const first = r.log.find(e => e.type === 'cast');
      if (!first || first.spell !== k || first.t !== 0) throw new Error('the engine did not start with ' + k + ': ' + JSON.stringify(first));
      o.cast = first.castTime; o.gcd = first.gcd; o.cost = Math.round(st.maxMana) - first.mana;
      for (const e of r.log) if (e.spell === k && !e.crit) {
        if (e.type === 'hit') o.direct = e.dmg;
        if (e.type === 'tick') { o.dmg[e.n - 1] = e.dmg; o.of = e.of; }
      }
      const taps = r.log.filter(e => e.spell === 'lifeTap');
      if (taps.length) { engine.tapMana = Math.max(engine.tapMana || 0, ...taps.map(e => e.gain)); engine.tapHealth = Math.round(r.health.tap / r.lifeTaps); }
    }
  }
}
// one spell under two keys in the sim (shadowBoltMax: Shadow Bolt at its highest rank): the games have it once
const SAME_AS = {};
for (const k of Object.keys(WL.SPELLS)) { const first = Object.keys(WL.SPELLS).find(q => WL.SPELLS[q].id === WL.SPELLS[k].id); if (first !== k) SAME_AS[k] = first; }
const pictures = (() => { const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'web', 'icons.js'), 'utf8'), ctx); return ctx.window.ARCADE_ICONS; })();

// ---- the comparison: a list of what is wrong with this data ----
const same = (a, b) => typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 2e-6
  : a && b && typeof a === 'object' && typeof b === 'object' ? [...new Set([...Object.keys(a), ...Object.keys(b)])].every(k => same(a[k], b[k])) : a === b;
const show1 = v => v === undefined ? 'nothing' : JSON.stringify(v);
let listed = [];
function problemsOf(A) {
  const bad = [], small = [];
  const is = (what, have, want) => { if (!same(have, want)) bad.push(what + ': ' + show1(have) + ', the sim has ' + show1(want)); };
  // spells: every field used or explained
  for (const k of Object.keys(A.SPELLS)) if (!WL.SPELLS[k]) bad.push('spell ' + k + ' is gone from the sim');
  const seen = {};
  for (const k of Object.keys(A.SPELLS)) for (const f of ['id', 'name']) { const v = f + ' ' + A.SPELLS[k][f]; if (seen[v]) bad.push('spells ' + seen[v] + ' and ' + k + ' have the same ' + v + ': twice in the puzzles'); seen[v] = k; }
  for (const k of Object.keys(WL.SPELLS)) {
    if (SAME_AS[k]) continue;
    const s = WL.SPELLS[k], o = A.SPELLS[k];
    if (!o) { bad.push('spell ' + k + ' is missing'); continue; }
    for (const f of Object.keys(s)) {
      if (o[f] !== undefined) { is(k + '.' + f, o[f], s[f]); continue; }
      const why = IGNORED[f];
      if (!why || (why.length > 1 && !why.slice(1).includes(k))) bad.push('the sim\'s ' + k + ' has "' + f + '" = ' + show1(s[f]) + ', which gen-data.js drops: use it there, or say in IGNORED (check-data.js) why no game needs it');
    }
    if (!o.text) bad.push('spell ' + k + ' has no text');
  }
  // talents
  is('the talents', A.TALENT_ORDER, WL.TALENTS.map(t => t.key));
  for (const t of WL.TALENTS) {
    const o = A.TALENTS[t.key] || {};
    for (const f of ['name', 'tree', 'ranks', 'row', 'col', 'req']) is('talent ' + t.key + '.' + f, o[f], t[f] === null ? undefined : t[f]);
    is('talent ' + t.key + '.v', o.v || {}, t.v || {});
  }
  // ids and pictures
  const ids = [];
  for (const [what, list] of [['spell', A.SPELLS], ['talent', A.TALENTS], ['demon', A.PETS], ['consumable', A.CONSUMABLES]])
    for (const k of Object.keys(list)) ids.push([what + ' ' + k, list[k].id || list[k].spell, list[k].item]);
  for (const r of A.RESULTS.spells) if (r.icon) ids.push(['damage ' + r.spell, r.icon]);
  for (const [what, spell, item] of ids) {
    if (!spell && !item) bad.push(what + ' has no spell id: a "?" on the screen');
    else if (!pictures[spell ? 'spell:' + spell : 'item:' + item]) bad.push(what + ' (' + (spell || item) + ') has no picture in web/icons.js: a "?" on the page');
  }
  // the character
  const ch = A.CHARACTER, st = engine.stats, sb = engine.table.shadowBolt;
  const want = { sp: st.sp, critPct: Math.round(st.critPct * 100) / 100, hitPct: Math.min(st.hitPct, 99), hastePct: st.hastePct, critMult: sb.critMult, mp5: st.mp5,
    spi: Math.round(st.spi), maxMana: Math.round(st.maxMana), maxHealth: Math.round(st.maxHealth), gcd: engine.ticks.shadowBolt.gcd,
    shadowBoltDmg: engine.ticks.shadowBolt.direct, shadowBoltCast: engine.ticks.shadowBolt.cast };
  for (const f of Object.keys(want)) is('character ' + f, ch[f], want[f]);
  if (engine.tapMana === undefined) bad.push('the engine never cast Life Tap in the fights of this check');
  is('Life Tap: mana (A.CHARACTER.tapMana)', ch.tapMana, engine.tapMana);
  is('Life Tap: health (A.CHARACTER.tapHealth)', ch.tapHealth, engine.tapHealth);
  is('Curse of the Elements: damage taken (A.CURSE_ELEMENTS_PCT)', A.CURSE_ELEMENTS_PCT, WL.SPELLS.curseOfElements.dmgTakenPct);
  // the cast table: the sim's table, and what the engine did
  for (const k of PLAY) if (!A.CAST[k]) bad.push('A.CAST has no ' + k);
  for (const k of Object.keys(A.CAST)) {
    const c = A.CAST[k], x = engine.table[k], s = WL.SPELLS[k], e = engine.ticks[k];
    if (!x) { bad.push('A.CAST.' + k + ' is not a spell of the character'); continue; }
    is('A.CAST.' + k + '.cast', c.cast, e ? e.cast : x.cast);
    is('A.CAST.' + k + '.cost', c.cost, e ? e.cost : Math.round(x.cost));
    is('A.CAST.' + k + '.cd', c.cd, s.cd);
    is('A.CAST.' + k + '.direct', c.direct, e ? e.direct : x.directDmg ? Math.round(x.directDmg) : undefined);
    if (!s.tickEvery) { is('A.CAST.' + k + '.tick', c.tick, undefined); continue; }
    is('A.CAST.' + k + '.tick', c.tick, Math.round(x.tickDmg * 10) / 10);
    is('A.CAST.' + k + '.ticks', c.ticks, e ? e.of : x.ticks);
    is('A.CAST.' + k + '.every', c.every, s.tickEvery);
    is('A.CAST.' + k + '.duration', c.duration, s.duration);
    // each tick as the engine dealt it
    if (e) for (let i = 0; i < c.ticks; i++) {
      const mine = c.tick * (c.ramp ? c.ramp[i] : 1);
      if (e.dmg[i] === undefined) bad.push('the engine never dealt tick ' + (i + 1) + ' of ' + k + ' without a crit');
      else if (Math.abs(mine - e.dmg[i]) > 0.6) bad.push(k + ', tick ' + (i + 1) + ': ' + mine.toFixed(1) + ' damage, the engine deals ' + e.dmg[i]);
    }
  }
  // the published results
  const R = WL.DEFAULT_RESULTS, builds = JSON.parse(R.builds), RES = A.RESULTS, one = v => Math.round(v * 10) / 10;
  is('results of', RES.generated, R.generated);
  is('the builds', Object.keys(RES.builds).sort(), builds.map(b => b.key).sort());
  is('the DPS of the builds', RES.dps.map(r => r.build + ' ' + r.dps), R.results.map((r, i) => R.keys[i] + ' ' + one(r.dps)));
  for (const k of Object.keys(R.weights)) for (const w of ['sp', 'hitPct', 'critPct', 'hastePct']) is('weight ' + k + ' ' + w, (RES.weights[k] || {})[w], R.weights[k].w[w]);
  R.results.forEach((r, i) => {
    if (r.race !== 'human') return;
    const all = Object.values(r.bySpell).reduce((a, x) => a + x.dmg, 0);
    const sum = {};
    for (const s of Object.keys(r.bySpell)) { const t = sum[SAME_AS[s] || s] = sum[SAME_AS[s] || s] || { dmg: 0, casts: 0 }; t.dmg += r.bySpell[s].dmg; t.casts += r.bySpell[s].casts || 0; }
    for (const s of Object.keys(sum)) {
      const x = sum[s], share = 100 * x.dmg / all, row = RES.spells.find(q => q.build === R.keys[i] && q.spell === s);
      const line = s + ' ' + share.toFixed(2) + '% of ' + R.keys[i];
      if (row) { is('damage of ' + s + ' in ' + R.keys[i], row.dmg, Math.round(x.dmg)); is('casts of ' + s + ' in ' + R.keys[i], row.casts, one(x.casts)); if (!row.name) bad.push(line + ' has no name'); }
      else if (x.dmg > 0) { if (TRINKET.test(s) || share < SMALL) small.push(line); else bad.push('damage without a row in A.RESULTS: ' + line + ' - name it in gen-data.js'); }
    }
  });
  listed = small;
  return bad;
}

const bad = problemsOf(D), notShown = listed;
console.log('sim ' + REF + ': ' + Object.keys(D.SPELLS).length + ' spells, ' + D.TALENT_ORDER.length + ' talents, ' + Object.keys(D.CAST).length + ' casts, ' + D.RESULTS.spells.length + ' damage rows; Life Tap in the engine: +' + engine.tapMana + ' mana for ' + engine.tapHealth + ' health');
if (notShown.length) console.log('damage without a row, on purpose: ' + notShown.join(', '));
// how far the sim has moved on
try {
  const n = +git('rev-list', '--count', REF + '..origin/main').trim(), pushed = git('branch', '-r', '--contains', REF).includes('origin/main');
  if (n) console.log('WARNING: Data.lua is ' + n + ' commit' + (n > 1 ? 's' : '') + ' behind the sim\'s newest pushed one (' + git('rev-parse', '--short', 'origin/main').trim() + '): SIM_REF=origin/main node tools/gen-data.js');
  if (!pushed) console.log('WARNING: the sim has not pushed ' + REF);
} catch (e) { console.log('WARNING: cannot tell how far the sim has moved on (no origin/main there)'); }
if (bad.length) { console.log('FAIL: ' + bad.length + ' differences\n  ' + bad.join('\n  ')); process.exit(1); }

// ---- does this check notice? the ways the data was wrong before, one at a time ----
const BREAK = {
  'Bane of Agony without its ramp': A => { delete A.SPELLS.baneOfAgony.ramp; delete A.CAST.baneOfAgony.ramp; },
  'the ramp only missing in A.CAST': A => { delete A.CAST.baneOfAgony.ramp; },
  'no Demonic Brand': A => { A.RESULTS.spells = A.RESULTS.spells.filter(r => r.spell !== 'pet:brand'); },
  'Life Tap for 424 health': A => { A.CHARACTER.tapHealth = 424; },
  'a talent without a spell id': A => { delete A.TALENTS.nightfall.spell; },
  'a spell without a picture': A => { A.SPELLS.wrack.id = 1; },
  'an old cast time': A => { A.CAST.corruption.cast = 1.5; },
  'a spell twice': A => { A.SPELLS.shadowBoltMax = Object.assign({}, A.SPELLS.shadowBolt, { name: 'Shadow Bolt (highest rank)' }); },
  'an old curse': A => { A.CURSE_ELEMENTS_PCT = 8; },
};
const missed = Object.keys(BREAK).filter(k => { const A = JSON.parse(JSON.stringify(D)); BREAK[k](A); return !problemsOf(A).length; });
if (missed.length) { console.log('FAIL: this check does not notice: ' + missed.join(', ')); process.exit(1); }
console.log('OK: Data.lua is what the sim does (and ' + Object.keys(BREAK).length + ' kinds of broken data are noticed)');
