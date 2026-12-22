// Spell Gems: a bot plays whole games through the board (mouse clicks on cells, the way a player does), always taking
// the move that clears the most. Checks: boards start with no match and a move, a swap without a match is refused and
// costs nothing, damage is the gems' real numbers, specials get made and go off, no gem is ever lost (64 on the
// board after every step), bosses fall, games end, no Lua errors.
// Also: a beaten boss counts for the best right away, also when New game is clicked before the board has settled.
// And: the run is saved after every swap as plain tables and goes on after a reload exactly as it would have without one
// (the same swaps give the same boards); a save that does not fit gives way to a new run. New game asks first while a run
// is on, and takes the yellow frame of a picked gem away.
//   node tools/check-gems.js [games=6]
const { boot } = require('./host.js');
const GAMES = +process.argv[2] || 6;
const host = boot();
host.run(`
local A = __ADDON_NS
local M = A.GemsRules
local made = {}
-- set-up boards: no runs but the one the swap makes
local function board()
  local s = M.new(1)
  local id = 1000
  s.nextId = 2000
  for r = 1, 8 do for c = 1, 8 do id = id + 1; s.grid[r][c] = { id = id, t = ((c + 2 * r + (r % 2)) % 3) + 3 } end end
  return s
end
local function first(s, a, b)
  assert(#M.runs(s.grid) == 0, 'the board has runs before the swap')
  local st = M.swap(s, a, b)[2]
  local n, m = 0, {}
  for _ in pairs(st.cleared) do n = n + 1 end
  local on = {}
  for r = 1, 8 do for c = 1, 8 do on[st.grid[r][c].id] = true end end
  for id, sp in pairs(st.made) do m[#m + 1] = sp .. (on[id] and '' or ' (gone)') end
  return table.concat(m, ',') .. ' ' .. n
end
-- five in a row crossed by three: Rain of Fire both ways round
function GFIVE(dir)
  local s = board()
  local function put(i, j) if dir == 'h' then s.grid[i][j].t = 1 else s.grid[j][i].t = 1 end end
  for j = 2, 6 do if j ~= 4 then put(4, j) end end
  put(5, 4); put(6, 4); put(3, 4)
  return first(s, dir == 'h' and { 3, 4 } or { 4, 3 }, { 4, 4 })
end
-- four in a row with a Hellfire gem in it: it goes off, and the new line gem is there afterwards
function GEATEN(where)
  local s = board()
  for c = 2, 5 do if c ~= 4 then s.grid[4][c].t = 1 end end
  s.grid[3][4].t = 1
  if where == 'moved' then s.grid[3][4].sp = 'area' elseif where == 'other' then s.grid[4][2].sp = 'area' end
  return first(s, { 3, 4 }, { 4, 4 })
end
-- H while gems fall and right before the hinted move: at rest every gem is whole and on its cell
function GHINT()
  local g = A.games.gems.obj
  local function run(t) for _ = 1, t * 50 do g:OnUpdate(0.02); A.Kit.tick(0.02) end end
  local bad = {}
  local function look(what)
    for r = 1, M.N do for c = 1, M.N do
      local v = g.views[g.s.grid[r][c].id]
      local x, y = g:cellPos(r, c)
      local _, _, _, px, py = v:GetPoint(1)
      if v:GetAlpha() < 0.99 then bad[#bad + 1] = what .. ': see-through ' .. r .. ' ' .. c end
      if math.abs(px - x) > 1 or math.abs(py - y) > 1 then bad[#bad + 1] = what .. ': off its cell ' .. r .. ' ' .. c end
    end end
  end
  g:newGame(); run(0.1); g:OnKey('H'); run(2); look('H while falling')
  for _, wait in ipairs({ 0.1, 0.2, 0.36, 0.5 }) do
    local a, b = M.findMove(g.s)
    g:OnKey('H'); run(wait); g:try(a, b); g:OnKey('H'); run(12); look('move ' .. wait .. ' s after H')
    if g.s.done then g:newGame(); run(1) end
  end
  return table.concat(bad, ', ')
end
function GSTART(seed)
  local s = M.new(seed)
  local runs = #M.runs(s.grid)
  local a = M.findMove(s)
  return runs .. ' ' .. (a and 'move' or 'none')
end
-- the move that clears most (tried on a copy), else the first one
local function best(s)
  local bestA, bestB, bestN
  for r = 1, M.N do for c = 1, M.N do
    for _, d in ipairs({ { 0, 1 }, { 1, 0 } }) do
      local a, b = { r, c }, { r + d[1], c + d[2] }
      if b[1] <= M.N and b[2] <= M.N and M.valid(s, a, b) then
        local g = s.grid
        local x, y = g[a[1]][a[2]], g[b[1]][b[2]]
        g[a[1]][a[2]], g[b[1]][b[2]] = y, x
        local n = 0
        for _, run in ipairs(M.runs(g)) do n = n + #run.cells end
        if x.sp == 'bomb' or y.sp == 'bomb' then n = n + 20 end
        g[a[1]][a[2]], g[b[1]][b[2]] = x, y
        if not bestN or n > bestN then bestA, bestB, bestN = a, b, n end
      end
    end
  end end
  return bestA, bestB
end
local function count(g) local n = 0; for r = 1, M.N do for c = 1, M.N do if g[r][c] then n = n + 1 end end end; return n end
function GCLICK(g, rc)
  local x, y = g:cellPos(rc[1], rc[2])
  local l, t = g.board:GetLeft(), g.board:GetTop()
  local sc = g.board:GetEffectiveScale()
  __webCursor((l + x) * sc, (t + y) * sc)
  g:down(); g:up()
end
function GPLAY()
  local g = A.games.gems.obj
  g:newGame()
  local s = g.s
  local moves, lost, refused, specials, fired = 0, 0, 0, {}, 0
  -- a swap that does nothing: find two neighbours that make no match
  for r = 1, M.N do for c = 1, M.N - 1 do
    if not M.valid(s, { r, c }, { r, c + 1 }) and refused == 0 then
      local before = s.moves
      GCLICK(g, { r, c }); GCLICK(g, { r, c + 1 })
      refused = (s.moves == before and not g.busy) and 1 or -1
    end
  end end
  local guard = 0
  while not s.done and guard < 400 do
    guard = guard + 1
    local a, b = best(s)
    if not a then break end
    local had = {}
    for r = 1, M.N do for c = 1, M.N do local x = s.grid[r][c]; if x.sp then had[x.id] = x.sp end end end
    GCLICK(g, a); GCLICK(g, b)
    moves = moves + 1
    for _, st in ipairs(g.queue) do
      if count(st.grid) ~= M.N * M.N then lost = lost + 1 end
      for _, sp in pairs(st.made or {}) do specials[sp] = (specials[sp] or 0) + 1 end
      for id in pairs(st.cleared or {}) do if had[id] then fired = fired + 1 end end
    end
    while g.busy do g:OnUpdate(0.05) end
  end
  local sp = {}
  for k, v in pairs(specials) do sp[#sp + 1] = k .. '=' .. v end
  table.sort(sp)
  return string.format('%d %d %d %d %.0f %d %s', moves, s.level, lost, refused, s.total, fired, table.concat(sp, ','))
end
function GDMG() return string.format('%.1f %.1f %d', M.castDamage('shadowBolt'), M.gemDamage(1) * 3, M.gemDamage(M.TAP)) end
`, '=gbot');
let fail = '';
// the bot points the cursor where it clicks
host.run(`function __webCursor(x, y) __CURX, __CURY = x, y end`);
host.run(`local old = GetCursorPosition; function GetCursorPosition() if __CURX then return __CURX, __CURY end; return old() end`);
for (let i = 1; i <= 30; i++) { const st = String(host.call('GSTART', i)); if (st !== '0 move') fail += 'board ' + i + ' starts with ' + st + '\n'; }
const [sb, three, tap] = String(host.call('GDMG')).split(' ').map(Number);
if (Math.abs(sb - three) > 0.1 || tap !== 0) fail += 'gem damage: ' + [sb, three, tap].join(' ') + '\n';
host.run('__ADDON_NS.open("gems")'); host.layout();
let specials = {}, bosses = 0, fired = 0;
for (let i = 1; i <= GAMES && !host.errors.length; i++) {
  host.run('math.randomseed(' + i + ')');
  const out = String(host.call('GPLAY')).split(' ');
  const [moves, level, lost, refused, total, f] = out.map(Number);
  for (const x of (out[6] || '').split(',').filter(Boolean)) { const [k, v] = x.split('='); specials[k] = (specials[k] || 0) + +v; }
  bosses += level - 1; fired += f;
  console.log('game ' + i + ': ' + moves + ' moves, reached boss ' + level + ', ' + Math.round(total) + ' damage');
  if (lost) fail += 'game ' + i + ': gems lost in ' + lost + ' steps\n';
  if (refused !== 1) fail += 'game ' + i + ': a swap without a match was not refused cleanly\n';
}
console.log('specials made: ' + JSON.stringify(specials) + ', set off: ' + fired + ', bosses beaten: ' + bosses);
if (!specials.row && !specials.col) fail += 'no line gem was ever made\n';
if (!fired) fail += 'no special ever went off\n';
if (!bosses) fail += 'the bot never beat a boss\n';
host.run(`
local A = __ADDON_NS
local M = A.GemsRules
function GBEST()
  local g = A.games.gems.obj
  g.db.best = nil
  g:newGame()
  g.s.hp = 1                 -- the first match beats the boss
  local a, b
  for i = 1, 40 do
    a, b = M.findMove(g.s)
    GCLICK(g, a); GCLICK(g, b)
    if g.s.level > 1 then break end
    while g.busy do g:OnUpdate(0.05) end
  end
  if g.s.level ~= 2 then return 'no boss beaten' end
  g.newBtn:Click()           -- 'Sure?'
  g.newBtn:Click()
  if g.s.level ~= 1 then return 'no new game after the second click' end
  if g.db.best ~= 1 then return 'New game lost the beaten boss: best ' .. tostring(g.db.best) end
  g:OnUpdate(0.05)
  if g.msg:GetText() ~= '' then return 'the old run\\'s result shows in the new game: ' .. g.msg:GetText() end
  return 'ok'
end
`, '=gbest');
const gb = String(host.call('GBEST'));
console.log('best kept: ' + gb);
if (gb !== 'ok') fail += 'best kept: ' + gb + '\n';
// ---- saved runs ----
const BOT2 = String.raw`
local A = __ADDON_NS
local M = A.GemsRules
local function obj() return A.games.gems.obj end
-- the board and the numbers as text
function GSTATE()
  local s = obj().s
  local out = { string.format('%d %d %.3f %.3f %d', s.level, s.moves, s.damage, s.total, s.taps) }
  for r = 1, M.N do for c = 1, M.N do local x = s.grid[r][c]; out[#out + 1] = string.format('%d', x.t) .. (x.sp or '') end end
  return table.concat(out, ' ')
end
function GSWAPS(n)
  local g = obj()
  for _ = 1, n do
    local a, b = M.findMove(g.s)
    if g.s.done or not a then break end
    g:try(a, b)
    while g.busy do g:OnUpdate(0.05) end
  end
end
local function plain(v, path)
  if type(v) == 'function' or type(v) == 'userdata' then return path end
  if type(v) == 'table' then for k, x in pairs(v) do local p = plain(x, path .. '.' .. tostring(k)); if p then return p end end end
end
function GPLAIN() return plain(A.db('gems').run, 'run') or (A.db('gems').run and 'ok' or 'nothing saved') end
function GSAVED() return A.db('gems').run ~= nil end
function GLOST()
  local g, old = obj(), GetCursorPosition
  local function at(rc)
    local x, y = g:cellPos(rc[1], rc[2])
    local sc = g.board:GetEffectiveScale()
    GetCursorPosition = function() return (g.board:GetLeft() + x) * sc, (g.board:GetTop() + y) * sc end
  end
  local a, b = A.GemsRules.findMove(g.s)
  at(a); g:down(); g:up()
  local moves = g.s.moves
  at(b)
  g:down(); if g.OnPause then g:OnPause() end; g:up()
  GetCursorPosition = old
  return tostring(g.s.moves == moves and not g.busy) .. " " .. tostring(g.sel_ ~= nil and g.sel_[1] == a[1] and g.sel_[2] == a[2])
end
function GMSG() return obj().newBtn.label:GetText() .. '|' .. tostring(obj().sel:IsShown()) .. '|' .. obj().msg:GetText() end
-- first gem that falls in, swap after swap: how often each step from one to the next comes (of 6)
function GDRAWS()
  local s, last, n = { seed = 77 }, nil, { 0, 0, 0, 0, 0, 0 }
  for _ = 1, 1200 do local t = M.rand(s)(6); if last then local d = (t - last) % 6 + 1; n[d] = n[d] + 1 end; last = t end
  return math.max(table.unpack(n)) .. ' ' .. math.min(table.unpack(n))
end
`;
const five = ['h', 'v'].map(d => host.call('GFIVE', d)).join(', ');
if (!/^bomb \d+, bomb \d+$/.test(five)) fail += 'five in a row crossed by three make: ' + five + '\n';
const eaten = ['none', 'other', 'moved'].map(d => String(host.call('GEATEN', d)));
if (eaten[0] !== 'row 3' || !/^row \d+$/.test(eaten[1]) || !/^row \d+$/.test(eaten[2]) || +eaten[1].slice(4) < 8 || +eaten[2].slice(4) < 8) fail += 'a Hellfire gem in a four (none, another, the moved one): ' + eaten.join(', ') + '\n';
const hinted = String(host.call('GHINT'));
if (hinted) fail += hinted + '\n';
function reload(store) { const h = boot({ storage: { ...store } }); h.run(BOT2, '=gsave'); h.run('__ADDON_NS.open("gems")'); h.layout(); return h; }
{
  const [mx, mn] = String(reload({}).call('GDRAWS')).split(' ').map(Number);
  if (mx > 270 || mn < 140) fail += 'the gems of a swap follow those of the swap before: ' + mx + ' / ' + mn + ' of 1200, should be about 200\n';
  const one = reload({});
  one.run('math.randomseed(5); __ADDON_NS.games.gems.obj:newGame()');
  if (one.call('GSAVED')) fail += 'a run without a swap is saved\n';
  
  for (let i = 0; i < 2; i++) {
    one.call('GSWAPS', 4);
    const p = String(one.call('GPLAIN'));
    if (p !== 'ok') { fail += 'the saved run: ' + p + '\n'; break; }
    const text = String(one.call('__webSave', 'WarlockArcadeDB'));
    const two = reload({ 'saved:WarlockArcade': text });
    if (two.call('GSTATE') !== one.call('GSTATE')) fail += 'another board after a reload\n  ' + one.call('GSTATE') + '\n  ' + two.call('GSTATE') + '\n';
    one.call('GSWAPS', 2); two.call('GSWAPS', 2);
    if (two.call('GSTATE') !== one.call('GSTATE')) fail += 'the run goes on differently after a reload\n';
    if (two.errors.length) fail += two.errors.join('\n') + '\n';
  }
  // saves that do not fit
  const two = reload({ 'saved:WarlockArcade': String(one.call('__webSave', 'WarlockArcadeDB')) });
  two.run('GOOD = __ADDON_NS.Kit.copy(WarlockArcadeDB.games.gems.run)');
  for (const [what, lua] of [['a gem that no longer exists', 'r.grid[3][3].t = 9'], ['a missing gem', 'r.grid[2][5] = nil'], ['a missing row', 'r.grid[8] = nil'], ['no moves', 'r.moves = 0'],
    ['a boss too far', 'r.level = 11'], ['no seed', 'r.seed = nil'], ['a text as number', 'r.damage = "x"'], ['two gems with one id', 'r.grid[1][1].id = r.grid[1][2].id'],
    ['an unknown special', 'r.grid[1][1].sp = "laser"'], ['a finished run', 'r.done = true'], ['no run at all', 'r = true']]) {
    two.run('__ADDON_NS.open(nil); local r = __ADDON_NS.Kit.copy(GOOD); ' + lua + '; WarlockArcadeDB.games.gems.run = r; __ADDON_NS.games.gems.obj.s = nil; __ADDON_NS.open("gems")');
    const st = String(two.call('GSTATE'));
    if (two.errors.length || !st.startsWith('1 20 0.000 0.000 0 ')) fail += 'a save with ' + what + ': ' + (two.errors[0] || st) + '\n';
    two.call('GSWAPS', 1);
    if (two.errors.length) fail += 'a save with ' + what + ', then a swap: ' + two.errors[0] + '\n';
    two.errors.length = 0;
  }
  // New game: asks while a run is on, for three seconds; the frame goes
  const msg = () => String(one.call('GMSG'));
  const state = one.call('GSTATE');
  one.run('local g = __ADDON_NS.games.gems.obj; g.newBtn:Click()');
  if (!msg().startsWith('Sure?|') || one.call('GSTATE') !== state) fail += 'New game with a run on does not ask: ' + msg() + '\n';
  one.advance(3.2);
  if (!msg().startsWith('New game|') || one.call('GSTATE') !== state) fail += 'the question stays: ' + msg() + '\n';
  one.run('local g = __ADDON_NS.games.gems.obj; g.sel_ = { 1, 1 }; g.sel:Show(); g.newBtn:Click(); g.newBtn:Click()');
  if (msg() !== 'New game|false|') fail += 'after New game (button, yellow frame, message): ' + msg() + '\n';
  if (!String(one.call('GSTATE')).startsWith('1 20 0.000') || one.call('GSAVED')) fail += 'the second click does not start a new run\n';
  one.run('__ADDON_NS.games.gems.obj.newBtn:Click()');
  if (!msg().startsWith('New game|')) fail += 'New game asks although nothing was played\n';
  if (one.errors.length) fail += one.errors.join('\n') + '\n';
  // a press that is taken away (the browser takes the touch over): the release after it swaps nothing
  const lost = String(one.call('GLOST'));
  if (lost !== 'true true') fail += 'a press taken away is still played (board as before, gem still picked): ' + lost + '\n';
  if (one.errors.length) fail += one.errors.join('\n') + '\n';
  console.log('saved runs: checked');
}
for (const n of host.nodes.values()) if (n.kind === 'font' && n.vis && n.text && /\bnil\b|NaN/.test(n.parsed.plain)) fail += 'text: ' + n.parsed.plain + '\n';
if (host.errors.length) { console.log('FAIL: Lua error\n' + host.errors.join('\n')); process.exit(1); }
if (fail) { console.log('FAIL:\n' + fail); process.exit(1); }
console.log('OK');
