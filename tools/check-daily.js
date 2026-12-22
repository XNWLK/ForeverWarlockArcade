// The daily puzzles of the five daily games. For 60 days each one is built through the game's own Daily button code:
// with whole-number seeds (the browser), with 1.0-style seeds (the game's numbers), and with pairs() walking its tables
// in other orders and table.sort fed its list back to front - always the same puzzle. Crack codes against exact
// arithmetic and against stored ones. Saved days: an older version's (its browser numbers made other puzzles), this
// version's, and both after the sim's data changed the same day - a finished day stays finished and counts once, a
// started one goes on only when it is still today's puzzle; Connections days saved by v0.2.37, whose boards could have a
// second fair answer. Streaks end when a day is skipped.
//   node tools/check-daily.js [part]   (the parts are in PARTS; without one: all of them, four at a time)
const { boot } = require('./host.js');
const PART = process.argv[2], PARTS = ['saves1', 'saves2', 'saves3', 'v237', 'same1', 'same2', 'day', 'streaks'];
if (!PART) {
  // four at a time, each in its own process
  const todo = PARTS.slice(); let running = 0, code = 0;
  const next = () => {
    while (todo.length && running < 4) {
      const p = todo.shift(); running++;
      require('child_process').execFile(process.execPath, [__filename, p], (e, out, err) => {
        if (e) code = 1;
        console.log(p + ': ' + (out + err).trim().replace(/\n?OK$/, ''));
        running--; next();
      });
    }
    if (!todo.length && !running) { console.log(code ? 'FAIL' : 'OK'); process.exitCode = code; }
  };
  next();
  return;
}
if (!PARTS.includes(PART)) { console.log('FAIL: no part ' + PART); process.exit(1); }
let fail = '';
const bad = t => { fail += t + '\n'; };
const GAMES = ['connections', 'iconle', 'guessdps', 'crack', 'warlockle'];
const BOT = `
local A = __ADDON_NS
local TODAY = 0
A.WarlockleRules.today = function() return TODAY end
-- (numbers from Node arrive as 3.0: floor makes them the whole numbers the browser has)
function DAY(d) TODAY = math.floor(d) end
-- a table as text, whatever the order of its keys and whether a number is 3 or 3.0
local function text(v)
  if type(v) == 'number' then return string.format('%.9g', v) end
  if type(v) ~= 'table' then return tostring(v) end
  local out = {}
  for k, x in next, v do out[#out + 1] = text(k) .. '=' .. text(x) end
  table.sort(out)
  return '{' .. table.concat(out, ',') .. '}'
end
local function state(key) local d = A.db(key).daily; return d.s or d end
function BUILD(key, d, float)
  TODAY = float and d + 0.0 or math.floor(d)
  assert(math.type(TODAY) == (float and 'float' or 'integer'))
  A.open(key)
  A.db(key).daily = nil
  A.games[key].obj:openDaily()
  return text(state(key))
end
function DAILIES(from, n, float)
  local out = {}
  for _, key in ipairs({ 'connections', 'iconle', 'guessdps', 'crack', 'warlockle' }) do
    for d = from, from + n - 1 do out[#out + 1] = key .. ' ' .. d .. ' ' .. BUILD(key, d, float) end
  end
  return table.concat(out, '\\n')
end
function CODE(d) BUILD('crack', d); return string.format('%d,%d,%d,%d', table.unpack(state('crack').code)) end
-- opens the game the way a player does: from the picker, then its Daily button
function OPEN(key)
  A.open(key)
  A.games[key].obj:openDaily()
  return text(state(key))
end
function STATE(key) return text(state(key)) end
function DONE(key) local s = state(key); return tostring(s.done) .. ' ' .. tostring(s.won) end
-- everything counted: played, won, streak, last day ... (not the day's puzzle)
function COUNTS(key)
  local t = {}
  for k, v in next, A.db(key) do if k ~= 'daily' then t[k] = v end end
  return text(t)
end
function COUNT(key, what) local db = A.db(key); if key == 'warlockle' then db = db.stats or {} end; return string.format('%d', db[what] or 0) end
function BEST(key) return A.games[key].bestLine() end
function SHOWN(key) return A.games[key].obj.stats:GetText() end
-- a wrong guess that was not made yet; false when there is none left
local function wrong(key, g, s)
  if key == 'connections' then
    for a = 1, 4 do for b = 1, 4 do
      if not s.done and not A.ConnectionsRules.isSolved(s, 1) and not A.ConnectionsRules.isSolved(s, 2) then
        g.picked = { s.groups[1].items[a], s.groups[2].items[b], s.groups[3].items[a], s.groups[4].items[b] }
        local n = #s.tries; g:submit(); if #s.tries > n then return end
      end
    end end
  elseif key == 'iconle' then
    for _, n in ipairs(A.IconleRules.names()) do
      local tried = A.IconleRules.isRight(s, n)
      for _, x in ipairs(s.guesses) do if x == n then tried = true end end
      if not tried then g:guess(n); return end
    end
  elseif key == 'crack' then
    for v = 1, 6 do if v ~= s.code[1] then for _ = 1, 4 do g:add(v) end; g:submit(); return end end
  elseif key == 'warlockle' then
    for _, k in ipairs(A.TALENT_ORDER) do if k ~= s.target and not g:guessed(k) then g:guess(k); return end end
  else g:nudge(1); g:lock(); if not s.done then g:lock() end end
end
function MISS(key) wrong(key, A.games[key].obj, state(key)) end
function WIN(key)
  local g, s = A.games[key].obj, state(key)
  if key == 'connections' then
    for i, x in ipairs(s.groups) do if not A.ConnectionsRules.isSolved(s, i) then g.picked = { x.items[1], x.items[2], x.items[3], x.items[4] }; g:submit() end end
  elseif key == 'iconle' then g:guess(A.IconleRules.answerOf(s).names[1])
  elseif key == 'crack' then for i = 1, 4 do g:add(s.code[i]) end; g:submit()
  elseif key == 'warlockle' then g:guess(s.target)
  else for _ = 1, 10 do if not s.done then g:lock() end end end
end
function LOSE(key) for _ = 1, 12 do if not state(key).done then wrong(key, A.games[key].obj, state(key)) end end end
-- the sim's data as if generated again: every name another one, the first talents and some spells gone
function REGEN()
  local gone = 0
  local keep = {}
  for i, k in ipairs(A.TALENT_ORDER) do if i <= 3 then A.TALENTS[k] = nil else keep[#keep + 1] = k end end
  A.TALENT_ORDER = keep
  A.SPELLS.baneOfDoom, A.SPELLS.hellfire = nil, nil
  for _, t in ipairs({ A.SPELLS, A.TALENTS, A.PETS, A.CONSUMABLES }) do for _, x in next, t do x.name = x.name .. ' II' end end
  for _, r in ipairs(A.RESULTS.dps) do r.dps = r.dps * 3 end
  for _, r in ipairs(A.RESULTS.spells) do r.dmg = r.dmg and r.dmg * 3 end
end
`;
function start(storage, prelude) {
  const h = boot({ storage: storage || {}, quiet: true, prelude });
  h.run(BOT, '=dailybot');
  if (h.errors.length) throw new Error(h.errors.join('\n'));
  return h;
}
// Lua errors so far, and any "nil" on screen
function errorsOf(h) {
  h.layout();
  for (const n of h.nodes.values()) if (n.kind === 'font' && n.vis && n.text && /\bnil\b|NaN/.test(n.parsed.plain)) h.errors.push('text: ' + n.parsed.plain);
  return h.errors.splice(0).map(e => String(e).split('\n')[0]).join(' / ');
}

// ---- the same puzzle everywhere ----
if (PART.startsWith('same')) {
const FROM = 20800, DAYS = 60;
const web = String(start().call('DAILIES', FROM, DAYS, false)).split('\n');
if (web.length !== GAMES.length * DAYS) bad('only ' + web.length + ' dailies were built');
function compare(what, h, float) {
  const got = String(h.call('DAILIES', FROM, DAYS, float)).split('\n');
  const err = errorsOf(h);
  if (err) bad(what + ': ' + err);
  const off = {};
  web.forEach((w, i) => { if (w !== got[i]) { const k = w.split(' ')[0]; off[k] = (off[k] || 0) + 1; } });
  console.log(DAYS + ' days, ' + what + ': ' + (Object.keys(off).length ? 'DIFFERENT ' + JSON.stringify(off) : 'the same'));
  for (const k in off) bad(k + ': ' + off[k] + ' of ' + DAYS + ' dailies differ with ' + what);
}
if (PART === 'same1') compare('the game\'s numbers', start(), true);
// pairs() in another order; table.sort gets its list the other way round, so ties would show
const order = body => `
local realNext, realSort = next, table.sort
local function name(k) return type(k) .. tostring(k) end
function pairs(t)
  local ks, i = {}, 0
  for k in realNext, t do ks[#ks + 1] = k end
  ${body}
  return function()
    while true do
      i = i + 1
      local k = ks[i]
      if k == nil then return nil end
      if t[k] ~= nil then return k, t[k] end
    end
  end, t
end
function table.sort(t, f)
  for a = 1, math.floor(#t / 2) do t[a], t[#t + 1 - a] = t[#t + 1 - a], t[a] end
  return realSort(t, f)
end
`;
if (PART === 'same1') compare('pairs() back to front', start(null, order('for a = 1, math.floor(#ks / 2) do ks[a], ks[#ks + 1 - a] = ks[#ks + 1 - a], ks[a] end')), false);
if (PART === 'same2') compare('pairs() from A to Z', start(null, order('realSort(ks, function(a, b) return name(a) < name(b) end)')), true);
if (PART === 'same2') compare('pairs() from Z to A', start(null, order('realSort(ks, function(a, b) return name(a) > name(b) end)')), false);

// ---- the numbers themselves: exact arithmetic (every product stays far below 2^53), and four days by heart ----
{
  const h = start();
  const exact = day => { let s = (day * 977 + 5) % 2147483646 + 1; return [1, 2, 3, 4].map(() => (s = s * 16807 % 2147483647) % 6 + 1).join(); };
  const FIXED = { 20744: '3,3,1,6', 20800: '6,4,2,6', 21000: '3,4,1,4', 25000: '4,6,5,1' };
  for (let d = 20744; d < 20744 + 400; d++) if (String(h.call('CODE', d)) !== exact(d)) { bad('Crack code of day ' + d + ': ' + h.call('CODE', d) + ', exact arithmetic says ' + exact(d)); break; }
  for (const d in FIXED) if (String(h.call('CODE', +d)) !== FIXED[d]) bad('Crack code of day ' + d + ' is ' + h.call('CODE', +d) + ', should be ' + FIXED[d]);
}

}
// ---- saved days ----
if (PART.startsWith('saves')) {
let kinds = 0, done = 0;
// a day started, won and lost with version 0.2.36 in the browser
const GROUPS = String.raw`{{cat="demons",label="Demons you can summon",diff=1,items={"Voidwalker","Succubus","Felhunter","Imp"}},
  {cat="improved",label="Called \"Improved ...\"",diff=2,items={"Improved Bane of Agony","Improved Health Funnel","Improved Life Tap","Improved Voidwalker"}},
  {cat="deep",label="The last two rows of a tree",diff=3,items={"Shadow Mastery","Master Demonologist","Incinerate","Demonic Pact"}},
  {cat="fireName",label="\"Fire\" in the name",diff=4,items={"Soul Fire","Fire and Brimstone","Elixir of Fire Power","Hellfire"}}}`;
const BOARD = String.raw`{"Felhunter","Soul Fire","Improved Life Tap","Hellfire","Improved Bane of Agony","Fire and Brimstone","Voidwalker","Demonic Pact","Improved Health Funnel","Incinerate","Master Demonologist","Improved Voidwalker","Succubus","Shadow Mastery","Imp","Elixir of Fire Power"}`;
const QS = String.raw`{{kind="casts",item={title="Bane of Agony",sub="in Incinerate Pandemic - how many casts?",icon=11713,value=1.7}},
  {kind="casts",item={title="Soul Fire",sub="in Fire Demo - how many casts?",icon=17924,value=7.6}},
  {kind="dps",item={title="Shadow Demo",sub="No racial - how much DPS?",icon=11661,value=1098.6}},
  {kind="dps",item={title="Incinerate DS",sub="Orc - how much DPS?",icon=1293813,value=1048.9}},
  {kind="dps",item={title="Fire Demo",sub="No racial - how much DPS?",icon=11668,value=1072.3}}}`;
const OLD = {
  progress: String.raw`{games={warlockle={daily={target="improvedLifeTap",guesses={"suppression","improvedCorruption"},daily=true,done=false,won=false,day=20800}},
    connections={daily={day=20800,s={seed=164716501,groups=GROUPS,board=BOARD,solved={1},mistakes=1,tries={"Improved Bane of Agony|Shadow Mastery|Soul Fire|Voidwalker","Felhunter|Imp|Succubus|Voidwalker"},done=false,won=false}}},
    iconle={daily={day=20800,s={answer=5,cx=0.4301414235169726,cy=0.38690403126501666,guesses={"Aftermath","Agonizing Flames"},done=false,won=false,daily=true}}},
    guessdps={daily={day=20800,s={qs=QS,at=3,guesses={41.944950000000006,41.944950000000006,1078.9972},points={0,0,29},total=29,done=false,daily=true}}},
    crack={daily={day=20800,s={code={2,4,5,5},tries={{guess={1,1,2,2},gold=0,silver=1}},done=false,won=false,daily=true}}}}}`,
  won: String.raw`{games={warlockle={daily={target="improvedLifeTap",guesses={"suppression","improvedCorruption","improvedLifeTap"},daily=true,done=true,won=true,day=20800,counted=true},stats={played=1,won=1,streak=1,lastWon=20800,best=1,dist={[3]=1}}},
    connections={daily={day=20800,s={seed=164716501,groups=GROUPS,board=BOARD,solved={1,2,3,4},mistakes=1,tries={"Improved Bane of Agony|Shadow Mastery|Soul Fire|Voidwalker","Felhunter|Imp|Succubus|Voidwalker","Improved Bane of Agony|Improved Health Funnel|Improved Life Tap|Improved Voidwalker","Demonic Pact|Incinerate|Master Demonologist|Shadow Mastery","Elixir of Fire Power|Fire and Brimstone|Hellfire|Soul Fire"},done=true,won=true}},lastDay=20800,played=1,won=1,streak=1,bestStreak=1},
    iconle={daily={day=20800,s={answer=5,cx=0.4301414235169726,cy=0.38690403126501666,guesses={"Aftermath","Agonizing Flames","Bane of Doom"},done=true,won=true,daily=true}},lastDay=20800,played=1,won=1,streak=1,bestStreak=1},
    guessdps={daily={day=20800,s={qs=QS,at=5,guesses={41.944950000000006,41.944950000000006,1078.9972,1078.9972,1078.9972},points={0,0,29,0,76},total=105,done=true,daily=true}},lastDay=20800,played=1,dailyTotal=105,dailyBest=105,best=105},
    crack={daily={day=20800,s={code={2,4,5,5},tries={{guess={1,1,2,2},gold=0,silver=1},{guess={2,4,5,5},gold=4,silver=0}},done=true,won=true,daily=true}},lastDay=20800,played=1,won=1,streak=1,bestStreak=1,best=2}}}`,
  lost: String.raw`{games={warlockle={daily={target="improvedLifeTap",guesses={"suppression","improvedCorruption","grimReach","soulHarvesting","improvedDrains","improvedBaneOfAgony"},daily=true,done=true,won=false,day=20800,counted=true},stats={played=1,streak=0}},
    connections={daily={day=20800,s={seed=164716501,groups=GROUPS,board=BOARD,solved={1},mistakes=4,tries={"Improved Bane of Agony|Shadow Mastery|Soul Fire|Voidwalker","Felhunter|Imp|Succubus|Voidwalker","Fire and Brimstone|Improved Health Funnel|Master Demonologist|Succubus","Elixir of Fire Power|Felhunter|Improved Life Tap|Incinerate","Demonic Pact|Hellfire|Imp|Improved Voidwalker"},done=true,won=false}},lastDay=20800,played=1,streak=0},
    iconle={daily={day=20800,s={answer=5,cx=0.4301414235169726,cy=0.38690403126501666,guesses={"Aftermath","Agonizing Flames","Amplify Curse","Bane","Bane of Agony","Bane of Havoc"},done=true,won=false,daily=true}},lastDay=20800,played=1,streak=0},
    guessdps={daily={day=20800,s={qs=QS,at=5,guesses={41.944950000000006,41.944950000000006,1078.9972,1078.9972,1078.9972},points={0,0,29,0,76},total=105,done=true,daily=true}},lastDay=20800,played=1,dailyTotal=105,dailyBest=105,best=105},
    crack={daily={day=20800,s={code={2,4,5,5},tries={{guess={1,1,2,2},gold=0,silver=1},{guess={1,1,2,2},gold=0,silver=1},{guess={1,1,2,2},gold=0,silver=1},{guess={1,1,2,2},gold=0,silver=1},{guess={1,1,2,2},gold=0,silver=1},{guess={1,1,2,2},gold=0,silver=1},{guess={1,1,2,2},gold=0,silver=1},{guess={1,1,2,2},gold=0,silver=1}},done=true,won=false,daily=true}},lastDay=20800,played=1,streak=0}}}`,
};
const SAVED = 20800;
const oldSave = mode => ({ 'saved:WarlockArcade': 'local GROUPS = ' + GROUPS + '\nlocal BOARD = ' + BOARD + '\nlocal QS = ' + QS + '\nWarlockArcadeDB = ' + OLD[mode] });
// the same with this version: played, saved (and the Connections board shuffled, which must not matter)
function newSave(mode) {
  const h = start();
  h.call('DAY', SAVED);
  for (const k of GAMES) { h.call('OPEN', k); h.call('MISS', k); if (mode === 'won') h.call('WIN', k); if (mode === 'lost') h.call('LOSE', k); }
  h.run('__ADDON_NS.open("connections"); __ADDON_NS.games.connections.obj:shuffle()');
  const err = errorsOf(h);
  if (err) bad('playing a day (' + mode + '): ' + err);
  const text = h.call('__webSave', 'WarlockArcadeDB');
  return { 'saved:WarlockArcade': String(text) };
}
for (const [version, make] of [['older version', oldSave], ['this version', newSave]]) for (const regen of [false, true]) for (const mode of ['progress', 'won', 'lost']) {
  if (kinds++ % 3 !== +PART.slice(5) - 1) continue;
  done++;
  const where = 'a day saved by ' + (version === 'older version' ? 'an ' : '') + version + ' (' + mode + (regen ? ', then new sim data' : '') + ')';
  const fresh = start(), h = start(make(mode));
  for (const x of [fresh, h]) { if (regen) x.run('REGEN()'); x.call('DAY', SAVED); }
  for (const k of GAMES) {
    const saved = String(h.call('STATE', k)), doneWas = String(h.call('DONE', k)), counts = String(h.call('COUNTS', k));
    const today = String(fresh.call('OPEN', k)), now = String(h.call('OPEN', k));
    let err = errorsOf(h);
    if (err) { bad(where + ', ' + k + ' opens with: ' + err); continue; }
    if (mode === 'progress') {
      // either untouched and really today's puzzle, or a new start
      const same = version === 'this version' && (!regen || k === 'crack');      // Crack does not use the sim's data
      if (same && now !== saved) bad(where + ', ' + k + ': the progress is gone');
      if (version === 'older version' && k !== 'warlockle' && now !== today) bad(where + ', ' + k + ': not started afresh\n   ' + now + '\n   ' + today);
      if (regen && !same && now !== today) bad(where + ', ' + k + ': old progress on a new puzzle\n   ' + now + '\n   ' + today);
      h.call('MISS', k); h.call('WIN', k);
      if (h.call('COUNT', k, 'played') !== '1' || !String(h.call('DONE', k)).startsWith('true')) bad(where + ', ' + k + ': finishing it counts ' + h.call('COUNT', k, 'played') + ' days, done ' + h.call('DONE', k));
    } else {
      if (String(h.call('DONE', k)) !== doneWas || !doneWas.startsWith('true')) bad(where + ', ' + k + ': done ' + doneWas + ' became ' + h.call('DONE', k));
      if (k !== 'guessdps' && !/^Today: /.test(h.call('BEST', k))) bad(where + ', ' + k + ': the picker says ' + h.call('BEST', k));
      h.call('OPEN', k);
      if (String(h.call('COUNTS', k)) !== counts) bad(where + ', ' + k + ': counted again: ' + counts + ' -> ' + h.call('COUNTS', k));
    }
    err = errorsOf(h);
    if (err) bad(where + ', ' + k + ': ' + err);
    // the next day is a new puzzle, and goes on with the streak
    h.call('DAY', SAVED + 1); h.call('OPEN', k);
    if (!String(h.call('DONE', k)).startsWith('false')) bad(where + ', ' + k + ': no new puzzle the next day');
    h.call('WIN', k);
    const streak = k === 'guessdps' ? '0' : mode === 'lost' ? '1' : '2';
    if (h.call('COUNT', k, 'played') !== '2' || h.call('COUNT', k, 'streak') !== streak) bad(where + ', ' + k + ': after the next day played ' + h.call('COUNT', k, 'played') + ', streak ' + h.call('COUNT', k, 'streak') + ' instead of 2 and ' + streak);
    err = errorsOf(h);
    if (err) bad(where + ', ' + k + ' the next day: ' + err);
    h.call('DAY', SAVED);
  }
}
console.log('saved days: ' + done + ' of ' + kinds + ' kinds, ' + GAMES.length + ' games each');

}
// ---- Connections days saved by v0.2.37: some boards had near misses on them and are other ones now ----
if (PART === 'v237') {
  const Q = l => '{' + l.map(x => JSON.stringify(x)).join(',') + '}';
  const G237 = {
    // Drain Soul next to "Spells that tick on the target": this day has a new board
    20800: [['demons', 'Demons you can summon', 1, ['Imp', 'Felhunter', 'Succubus', 'Voidwalker']], ['dots', 'Spells that tick on the target', 2, ['Corruption', 'Bane of Agony', 'Immolate', 'Bane of Doom']],
      ['rank5', 'Talents with 5 ranks', 3, ['Suppression', 'Master Demonologist', 'Shadow and Flame', 'Shadow Mastery']], ['soul', '"Soul" in the name', 4, ['Drain Soul', 'Soul Siphon', 'Soul Link', 'Soul Harvesting']]],
    // nothing to change: this day's board is the same
    20802: [['demoTal', 'Demonology talents', 1, ['Demonic Energies', 'Fel Vitality', 'Improved Felhunter', 'Demonic Pact']], ['channel', 'Channelled spells', 2, ['Wrack', 'Drain Life', 'Drain Soul', 'Rain of Fire']],
      ['rank5', 'Talents with 5 ranks', 3, ['Suppression', 'Ruin', 'Molten Skin', 'Malevolence']], ['baneName', '"Bane" in the name', 4, ['Bane of Agony', 'Bane of Doom', 'Bane of Havoc', 'Improved Bane of Agony']]],
  };
  const save = (day, how) => {
    const g = G237[day], done = how !== 'progress', solved = how === 'won' ? '{1,2,3,4}' : '{1}';
    return { 'saved:WarlockArcade': 'WarlockArcadeDB = {games={connections={daily={day=' + day + ',s={seed=1,groups={' + g.map(x => '{cat=' + JSON.stringify(x[0]) + ',label=' + JSON.stringify(x[1]) + ',diff=' + x[2] + ',items=' + Q(x[3]) + '}').join(',') +
      '},board=' + Q([].concat(...g.map(x => x[3])).sort()) + ',solved=' + solved + ',mistakes=' + (how === 'lost' ? 4 : 1) + ',tries={"a"},done=' + done + ',won=' + (how === 'won') + '}},' + (done ? 'lastDay=' + day + ',played=1,streak=' + (how === 'won' ? '1,won=1,bestStreak=1' : 0) : '') + '}}}' };
  };
  for (const day of [20800, 20802]) for (const how of ['progress', 'won', 'lost']) {
    const where = 'Connections ' + day + ' saved by v0.2.37 (' + how + ')';
    const fresh = start(), h = start(save(day, how));
    fresh.call('DAY', day); h.call('DAY', day);
    const today = String(fresh.call('OPEN', 'connections')), saved = String(h.call('STATE', 'connections')), counts = String(h.call('COUNTS', 'connections'));
    const now = String(h.call('OPEN', 'connections'));
    if (how !== 'progress') {
      if (now !== saved) bad(where + ': the finished puzzle changed');
      if (String(h.call('COUNTS', 'connections')) !== counts) bad(where + ': counted again');
    } else if (day === 20802) { if (now !== saved) bad(where + ': the progress is gone although the board is the same'); }
    else if (now === saved) bad(where + ': goes on with a board that has a second answer');
    else if (now !== today) bad(where + ': not today\'s puzzle');
    if (how === 'progress') { h.call('WIN', 'connections'); if (h.call('COUNT', 'connections', 'played') !== '1' || h.call('DONE', 'connections') !== 'true true') bad(where + ': cannot be finished'); }
    const err = errorsOf(h);
    if (err) bad(where + ': ' + err);
  }
  console.log('Connections days of v0.2.37: 6');
}
// ---- a daily left open past the change of day ----
if (PART === 'day') for (const k of GAMES) {
  const h = start();
  h.run("local A = __ADDON_NS\nfunction OPENDAY(key) local g = A.games[key].obj; return string.format('%d', g.day or g.s.day or 0) end\nfunction PICK(key) A.open(nil); A.open(key) end\nfunction PRACTICE(key) A.games[key].obj:openPractice() end\nfunction ISDAILY(key) return tostring(A.games[key].obj.s.daily) end", '=stale');
  const day = () => +h.call('OPENDAY', k), is = (want, what) => { if (day() !== want) bad(k + ': ' + what + ': shows day ' + day() + ' instead of ' + want); };
  // back from the picker: today's puzzle, finished or not
  h.call('DAY', 31000); h.call('PICK', k); is(31000, 'first opened');
  h.call('MISS', k); h.call('DAY', 31001); h.call('PICK', k); is(31001, 'a started one, opened again the next day');
  h.call('WIN', k); h.call('DAY', 31002); h.call('PICK', k); is(31002, 'a finished one, opened again the next day');
  // left on screen
  h.call('MISS', k); h.advance(1); h.call('DAY', 31003); h.advance(90, 0.5); is(31002, 'a started one on screen');
  h.advance(5, 5); is(31002, 'a started one after 5 s away');
  h.call('WIN', k); h.advance(20, 0.5); is(31002, 'finished 20 s ago or so');
  h.advance(5, 5); h.advance(0.1); is(31003, 'a finished one after 5 s away');
  h.call('WIN', k); h.advance(1); h.call('DAY', 31004); h.advance(20, 0.5); is(31003, 'a finished one just after the change of day');
  h.advance(50, 0.5); is(31004, 'a finished one a minute after the change of day');
  h.call('MISS', k); h.advance(1); h.call('DAY', 31005); h.advance(700, 700); h.advance(0.1); is(31005, 'a started one after 10 minutes away');
  // practice stays
  h.call('PRACTICE', k); h.advance(1); h.call('DAY', 31006); h.advance(700, 700); h.advance(90, 0.5); h.call('PICK', k);
  if (h.call('ISDAILY', k) === 'true') bad(k + ': a practice puzzle was replaced by the daily');
  const err = errorsOf(h);
  if (err) bad(k + ', change of day: ' + err);
}
if (PART === 'day') console.log('change of day: ' + GAMES.length + ' games');

// ---- streaks: a skipped day ends one ----
if (PART === 'streaks') for (const k of GAMES) if (k !== 'guessdps') {
  const h = start(), log = [];
  const shown = () => /streak (\d+)/.exec(h.call('SHOWN', k))[1];
  const day = (d, how) => { h.call('DAY', d); h.call('OPEN', k); const before = shown(); if (how) h.call(how, k); log.push(before + '>' + shown()); };
  day(30000, 'WIN'); day(30001, 'WIN'); day(30002, 'WIN');    // three in a row
  day(30004, 'WIN');                                          // 30003 skipped: starts at 1 again
  day(30005, null); day(30006, null);                         // yesterday's win still counts, the day before's does not
  day(30006, 'LOSE'); day(30007, 'WIN');
  const want = '0>1 1>2 2>3 0>1 1>1 0>0 0>0 0>1';
  if (log.join(' ') !== want) bad(k + ': streaks (before>after each day) ' + log.join(' ') + ' instead of ' + want);
  if (h.call('COUNT', k, k === 'warlockle' ? 'best' : 'bestStreak') !== '3') bad(k + ': best streak ' + h.call('COUNT', k, 'bestStreak') + ' instead of 3');
  const err = errorsOf(h);
  if (err) bad(k + ', streaks: ' + err);
}
if (fail) { console.log('FAIL:\n' + fail); process.exit(1); }
console.log('OK');
