// Perfect Rotation: for every puzzle, a new search must find nothing better than the stored best order, and that must
// beat a simple priority rotation and thousands of random orders (if random play beats the search, the search is too
// weak); DoT ticks after the fight and clipped ticks must not count, and Bane of Agony's ticks build up as in the sim.
// "Full mana" is the character's. Then plays the target order through the real spell buttons (3 stars), checks Undo, a
// spell refused for lack of mana, and nothing added after the fight is over. Times the search. Saves of older versions:
// stars stay, a best damage made with other numbers goes. The fight ends as soon as no spell can add damage any more,
// and never earlier.
//   node tools/check-rotation.js [random tries per puzzle=3000]
const { boot } = require('./host.js');
const TRIES = +process.argv[2] || 3000;
const host = boot();
host.run(`
local A = __ADDON_NS
local P = A.RotationRules
function RBEST(level)
  local t0 = os.clock()
  local d, seq = P.best(level, 40)   -- (the stored ones come from up to 1000 wide)
  local seqS = {}
  for k in P.PUZZLES[level].best:gmatch('%a+') do seqS[#seqS + 1] = k end
  local s, short = P.run(level, seqS)
  if short then return '0 0 0 0 the_last_spells_are_not_needed' end
  return string.format('%.1f %.2f %d %.1f %s', d, os.clock() - t0, #seq, s.dmg, tostring(P.over(s)))
end
-- a priority rotation: Agony, Corruption, Immolate when they are off, Shadow Bolt, Life Tap when short of mana
function RGREEDY(level)
  local s = P.start(level)
  local up = {}
  while not P.over(s) do
    local pick
    for _, k in ipairs({ 'baneOfAgony', 'corruption', 'immolate' }) do
      local l = s.ticks[k]
      local last = l and l[#l] or -1
      if not pick and last <= s.t and P.can(s, k) and s.len - s.t > 6 then pick = k end
    end
    if not pick then pick = P.can(s, 'shadowBolt') and 'shadowBolt' or 'lifeTap' end
    s = P.cast(s, pick)
  end
  return string.format('%.1f', s.dmg)
end
function RRANDOM(level, n)
  local best = 0
  for i = 1, n do
    local s = P.start(level)
    while not P.over(s) do
      local k = P.SPELLS[math.random(1, #P.SPELLS)]
      local x = P.cast(s, k)
      if x then s = x end
    end
    if s.dmg > best then best = s.dmg end
  end
  return string.format('%.1f', best)
end
function RRULES()
  local out = {}
  -- Corruption cast 2 s before the end of a 12 s fight at 10 s: no tick lands
  local s = P.start(1)
  for i = 1, 6 do s = P.cast(s, 'lifeTap') end
  local before = s.dmg
  s = P.cast(s, 'corruption')
  out[#out + 1] = (s and s.dmg == before) and 'late dot ok' or 'late dot BAD'
  -- Agony alone: a 12 s fight has its 6 weakest ticks, a 30 s fight all of them; twice in a row: the first one's ticks
  -- after the second are lost
  local c = A.CAST.baneOfAgony
  local function ticks(n) local d = 0; for k = 1, n do d = d + c.tick * A.SPELLS.baneOfAgony.ramp[k] end; return d end
  local function near(x, y) return math.abs(x - y) < 0.01 end
  if not A.SPELLS.baneOfAgony.ramp then return 'no ramp: BAD' end
  out[#out + 1] = near(P.cast(P.start(1), 'baneOfAgony').dmg, ticks(6)) and ticks(6) < 6 * c.tick * 0.7 and 'ramp ok' or 'ramp BAD'
  local a = P.cast(P.start(4), 'baneOfAgony')
  out[#out + 1] = near(a.dmg, c.tick * c.ticks) and 'full duration ok' or 'full duration BAD'
  local b = P.cast(P.cast(a, 'lifeTap'), 'baneOfAgony')
  out[#out + 1] = b.clipped == c.ticks - 1 and near(b.dmg, ticks(1) + c.tick * c.ticks) and 'clip ok' or 'clip BAD'
  -- the ticks on the timeline are the same ones
  local log = P.run(1, { 'baneOfAgony' }, true).casts[1].ticks
  local sum = 0
  for _, t in ipairs(log) do sum = sum + t.dmg end
  out[#out + 1] = #log == 6 and near(sum, ticks(6)) and 'timeline ok' or 'timeline BAD'
  local full = 0
  for i, p in ipairs(P.PUZZLES) do if p.note:lower():find('full mana') then full = full + 1; if p.mana ~= A.CHARACTER.maxMana then full = -9 end end end
  out[#out + 1] = full > 0 and 'full mana ok' or 'full mana BAD'
  -- 300 mana: no Shadow Bolt
  out[#out + 1] = (not P.can(P.start(5), 'shadowBolt')) and 'mana ok' or 'mana BAD'
  return table.concat(out, ' ')
end
-- the end of the fight: random orders to the end, then every way to go on with up to three more spells
function REND()
  local s = P.start(1)
  for _, k in ipairs({ 'corruption', 'baneOfAgony', 'immolate', 'shadowBolt', 'shadowBolt' }) do s = P.cast(s, k) or s end
  if not P.over(s) then return 'fight 1 goes on at ' .. s.t .. ' s although nothing can land' end
  local function more(x, depth, dmg)
    if depth == 0 then return false end
    for _, k in ipairs(P.SPELLS) do
      x.over = false
      local n = P.cast(x, k)
      if n and (n.dmg > dmg + 0.01 or more(n, depth - 1, dmg)) then return true end
    end
    return false
  end
  local early = 0
  for i = 1, 60 do
    local x = P.start((i - 1) % #P.PUZZLES + 1)
    while not P.over(x) do x = P.cast(x, P.SPELLS[math.random(1, #P.SPELLS)]) or x end
    if x.t < x.len - 0.001 then early = early + 1 end
    if more(x, 3, x.dmg) then return 'a fight ended at ' .. x.t .. ' s although a spell could still add damage' end
  end
  return early > 5 and 'ok' or 'no fight ended early'
end
function CLICK(b)
  local top = __web.topAt(b.__id)
  if top ~= b.__id then error('button covered by another frame', 2) end
  b:Click()
end
function RPLAY(level)
  local g = A.games.rotation.obj
  g:open(level)
  local t = g:target()
  local function btn(key) for _, b in ipairs(g.spellBtns) do if b.key == key then return b end end end
  -- one wrong spell and Undo first
  CLICK(btn('lifeTap')); CLICK(g.undoBtn)
  local undoOk = #g.seq == 0
  for _, k in ipairs(t.seq) do CLICK(btn(k)) end
  local n = #g.seq
  CLICK(btn('lifeTap'))
  local after = #g.seq == n
  return string.format('%s %s %d %s %.1f %.1f', tostring(undoOk), tostring(after), (A.db('rotation').stars or {})[level] or 0, g.msg:GetText(), g.s.dmg, t.dmg)
end
`, '=rbot');
host.run('__ADDON_NS.open("rotation")'); host.layout();
let fail = '';
const P = 6;
for (let lv = 1; lv <= P && !host.errors.length; lv++) {
  const [target, secs, casts, stored, storedOver] = String(host.call('RBEST', lv)).split(' ');
  // (below it is fine: the stored one may come from a wider search)
  if (storedOver !== 'true' || +stored < +target - 0.5) fail += 'puzzle ' + lv + ': the search finds a better order now (' + target + ') than the stored best (' + stored + ') - store the new one\n';
  if (+stored > +target * 1.03) fail += 'puzzle ' + lv + ': the search (' + target + ') stays far below the stored best (' + stored + ')\n';
  const greedy = +host.call('RGREEDY', lv);
  host.run('math.randomseed(' + lv + ')');
  const rnd = +host.call('RRANDOM', lv, TRIES);
  console.log('puzzle ' + lv + ': target ' + Math.round(target) + ' (' + casts + ' casts, searched in ' + (+secs).toFixed(2) + ' s; stored ' + Math.round(stored) + '), priority rotation ' + Math.round(greedy) + ' (' + (100 * greedy / target).toFixed(1) + '%), best of ' + TRIES + ' random ' + Math.round(rnd) + ' (' + (100 * rnd / target).toFixed(1) + '%)');
  if (greedy > target + 0.5) fail += 'puzzle ' + lv + ': the priority rotation beats the search\n';
  if (rnd > target + 0.5) fail += 'puzzle ' + lv + ': random play beats the search\n';
  const play = String(host.call('RPLAY', lv)).split(' ');
  if (play[0] !== 'true') fail += 'puzzle ' + lv + ': Undo did not take the spell back\n';
  if (play[1] !== 'true') fail += 'puzzle ' + lv + ': a spell was added after the fight\n';
  if (play[2] !== '3') fail += 'puzzle ' + lv + ': playing the target order gave ' + play[2] + ' stars: ' + play.slice(3).join(' ') + '\n';
}
const end = String(host.call('REND'));
console.log('the end of the fight: ' + end);
if (end !== 'ok') fail += end + '\n';
const rules = String(host.call('RRULES'));
console.log('rules: ' + rules);
if (/BAD/.test(rules)) fail += 'rules: ' + rules + '\n';
// a save of v0.2.37 (no targets saved: its damage was counted without the ramp), then one of this version
{
  const h = boot({ quiet: true, storage: { 'saved:WarlockArcade': 'WarlockArcadeDB = {games={rotation={level=1,stars={3,2,[4]=1},best={2763.2,4990.5,[4]=9950.25}}}}' } });
  h.run(`
local A = __ADDON_NS
local P = A.RotationRules
local function n(t) local c = 0; for _ in pairs(t or {}) do c = c + 1 end; return c end
function SAVED() local d = A.db('rotation'); return string.format('stars %d%d%d best %d', d.stars[1], d.stars[2], d.stars[4], n(d.best)) end
function MAKE() local g = A.games.rotation.obj; for i = 1, #P.PUZZLES do g:open(i); for k in P.PUZZLES[i].best:gmatch('%a+') do g:add(k) end end end
-- every saved best must be possible: at most the puzzle's target (these were made with its own best order)
function OVER() local g, d, c = A.games.rotation.obj, A.db('rotation'), 0; for i, b in pairs(d.best) do g:open(i); if b > g:target().dmg + 0.5 then c = c + 1 end end; return c .. ' ' .. n(d.best) end
function TIP()
  local g, t, c, K = A.games.rotation.obj, {}, A.CAST.baneOfAgony, A.Kit
  g:open(1)
  for _, l in ipairs(g:spellTip('baneOfAgony')) do t[#t + 1] = l[1] end
  t = table.concat(t, ' / ')
  local r = c.ramp or { 0 }
  return t:find('build up: ' .. K.num(c.tick * r[1]) .. ' damage at first, ' .. K.num(c.tick * r[#r]) .. ' at the end (' .. K.num(c.tick * c.ticks) .. ' in all)', 1, true) and 'ok' or t
end
`, '=rsave');
  h.run('__ADDON_NS.open("rotation")');
  const first = String(h.call('SAVED'));
  if (first !== 'stars 321 best 0') fail += 'a save of v0.2.37: ' + first + ' instead of its stars and no best\n';
  h.run('MAKE()');
  const over = String(h.call('OVER')), text = String(h.call('__webSave', 'WarlockArcadeDB'));
  if (over !== '0 6') fail += 'bests over the target, bests: ' + over + '\n';
  const again = boot({ quiet: true, storage: { 'saved:WarlockArcade': text } });
  again.run('__ADDON_NS.open("rotation")\nfunction COUNT() local n = 0; for _ in pairs(__ADDON_NS.db("rotation").best) do n = n + 1 end; return n end');
  if (+again.call('COUNT') !== 6) fail += 'this version\'s own bests are gone after a reload: ' + again.call('COUNT') + ' of 6\n';
  const tip = String(h.call('TIP'));
  if (tip !== 'ok') fail += 'the Bane of Agony tooltip says nothing about its build-up: ' + tip + '\n';
  if (h.errors.length || again.errors.length) fail += 'saves: ' + h.errors.concat(again.errors).join('\n') + '\n';
  console.log('saves: v0.2.37 ' + first + '; bests over the target, all: ' + over);
}
for (const n of host.nodes.values()) if (n.kind === 'font' && n.vis && n.text && /\bnil\b|NaN/.test(n.parsed.plain)) fail += 'text: ' + n.parsed.plain + '\n';
if (host.errors.length) { console.log('FAIL: Lua error\n' + host.errors.join('\n')); process.exit(1); }
if (fail) { console.log('FAIL:\n' + fail); process.exit(1); }
console.log('OK');
