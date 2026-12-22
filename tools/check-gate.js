// Demon Gate: a bot builds towers on the squares that cover the most road (clicking the board like the mouse), upgrades
// with spare gold and starts every wave; it must hold at least ten waves. Also: gold never below zero, no tower on the
// road, selling gives 60% back, enemies stay on the road, a champion at the gate costs five lives, towers hit with the
// spells' real damage.
// Also: right-click on an empty square builds nothing; New game asks first while a run is on; the best is kept after
// every wave held; towers and enemies are drawn with frames used again; IsLive only while a wave comes; "new best!" only
// for more waves than ever before; the DoTs tick as often as A.CAST says, the curse is A.CURSE_ELEMENTS_PCT.
//   node tools/check-gate.js
const { boot } = require('./host.js');
const host = boot();
host.run(`
local A = __ADDON_NS
local D = A.GateRules
local old = GetCursorPosition
function GetCursorPosition() if __CURX then return __CURX, __CURY end; return old() end
function clickCell(g, c, r, button)
  local sc = g.board:GetEffectiveScale()
  __CURX, __CURY = (g.board:GetLeft() + 8 + (c + 0.5) * D.CELL) * sc, (g.board:GetTop() - 8 - (r + 0.5) * D.CELL) * sc
  g:click(button or 'LeftButton')
end
-- every free square, by how many road squares its tower would reach
local function spots(s, range)
  local road, list = D.roadCells(), {}
  for r = 0, D.ROWS - 1 do for c = 0, D.COLS - 1 do
    if not road[r * 100 + c] and not D.towerAt(s, c, r) then
      local n = 0
      for k in pairs(road) do local rc, rr = k % 100, math.floor(k / 100); if (rc - c) ^ 2 + (rr - r) ^ 2 <= range * range then n = n + 1 end end
      list[#list + 1] = { c, r, n }
    end
  end end
  table.sort(list, function(a, b) return a[3] > b[3] end)
  return list
end
function GPLAY()
  local g = A.games.gate.obj
  g:newGame()
  local s = g.s
  local minGold, offRoad, plan = 0, 0, { 1, 1, 2, 3, 4, 1, 5, 6, 2, 4, 5, 2, 3, 5, 2, 4, 5, 5 }
  local built = 0
  local guard = 0
  while not s.done and guard < 100 do
    guard = guard + 1
    -- spend: the next tower of the plan on its best square, else upgrade the cheapest
    for k = 1, 6 do
      local kind = plan[(built % #plan) + 1]
      if s.gold >= D.TOWERS[kind].cost then
        local sp = spots(s, D.TOWERS[kind].range)[1]
        if sp then g.pick = kind; clickCell(g, sp[1], sp[2]); built = built + 1 end
      else
        local best
        for _, t in ipairs(s.towers) do local c = D.upgradeCost(t); if c and s.gold >= c + 60 and (not best or c < D.upgradeCost(best)) then best = t end end
        if best then g.sel = best; g:upgrade() end
      end
    end
    g:OnKey('SPACE')
    local inner = 0
    while s.running and not s.done and inner < 40000 do
      inner = inner + 1
      g:OnUpdate(1 / 30)
      if s.gold < minGold then minGold = s.gold end
      for _, e in ipairs(s.enemies) do local x, y = D.at(e.d); if x < -D.CELL or x > D.COLS * D.CELL + D.CELL or y < 0 or y > D.ROWS * D.CELL then offRoad = offRoad + 1 end end
    end
  end
  return string.format('%s %d %d %d %d %.0f %d', tostring(s.won), s.wave, s.lives, #s.towers, minGold, s.dealt, offRoad)
end
function GRULES()
  local out = {}
  local s = D.new()
  local road = D.ROAD[2]
  out[#out + 1] = (D.build(s, 1, road[1], road[2]) == nil) and 'road ok' or 'road BAD'
  local t = D.build(s, 2, 0, 0)
  local gold = s.gold
  local back = D.sell(s, t)
  out[#out + 1] = (back == math.floor(D.TOWERS[2].cost * 0.6) and s.gold == gold + back) and 'sell ok' or 'sell BAD'
  local u = D.new()
  u.wave = 5
  u.enemies = { { id = 1, kind = 'champion', d = D.TOTAL - 1, hp = 100, max = 100, dots = {} } }
  D.update(u, 0.1)
  out[#out + 1] = (u.lives == D.LIVES - 5) and 'champion ok' or ('champion BAD ' .. u.lives)
  -- a Shadow Bolt tower hits for Shadow Bolt's real damage
  local v = D.new()
  v.wave = 1
  local sb = D.build(v, 2, 3, 1)
  v.enemies = { { id = 1, kind = 'footman', d = 90, hp = 5000, max = 5000, dots = {} } }
  D.update(v, 0.01)
  local want = A.CAST.shadowBolt.direct * (1 + A.CHARACTER.critPct / 100 * (A.CHARACTER.critMult - 1))
  out[#out + 1] = (math.abs((5000 - v.enemies[1].hp) - want) < 0.5) and 'damage ok' or ('damage BAD ' .. (5000 - v.enemies[1].hp) .. ' ' .. want)
  return table.concat(out, ' ')
end
`, '=gbot');
host.run('__ADDON_NS.open("gate")'); host.layout();
let fail = '';
for (let i = 1; i <= 2 && !host.errors.length; i++) {
  host.run('math.randomseed(' + i + ')');
  const [won, wave, lives, towers, minGold, dealt, off] = String(host.call('GPLAY')).split(' ');
  console.log('bot ' + i + ': ' + (won === 'true' ? 'held all 15 waves' : 'fell in wave ' + wave) + ', ' + lives + ' lives left, ' + towers + ' towers, ' + dealt + ' damage');
  if (won !== 'true' && +wave < 10) fail += 'bot ' + i + ': fell in wave ' + wave + '\n';
  if (+minGold < 0) fail += 'gold went below zero\n';
  if (+off) fail += off + ' times an enemy was off the road\n';
}
const rules = String(host.call('GRULES'));
console.log('rules: ' + rules);
if (/BAD/.test(rules)) fail += rules + '\n';
host.run(`
local A = __ADDON_NS
local D = A.GateRules
function GSCREEN()
  local g = A.games.gate.obj
  g:newGame()
  local s = g.s
  g.pick = 1
  clickCell(g, 0, 0, 'RightButton')
  if #s.towers > 0 or s.gold ~= D.GOLD then return 'right-click on an empty square bought a tower' end
  -- nothing built yet: New game needs no second click
  g.newBtn:Click()
  if g.s == s then return 'New game on a fresh field should not ask' end
  s = g.s
  clickCell(g, 0, 0); clickCell(g, 1, 0)
  if #s.towers ~= 2 then return 'left-click does not build' end
  clickCell(g, 0, 0, 'RightButton')
  if #s.towers ~= 1 then return 'right-click does not sell' end
  g.newBtn:Click()
  if g.s ~= s then return 'one click on New game threw the run away' end
  if g.newBtn.label:GetText() ~= 'Sure?' then return 'New game does not ask' end
  for i = 1, 31 do g:OnUpdate(0.1) end
  if g.newBtn.label:GetText() ~= 'New game' then return 'Sure? does not go away' end
  g.newBtn:Click()
  if g.s ~= s then return 'one click after Sure? went away threw the run away' end
  g.newBtn:Click()
  if g.s == s then return 'the second click does not start a new game' end
  if g.newBtn.label:GetText() ~= 'New game' then return 'Sure? stays after the new game' end
  return 'ok'
end
function GBEST()
  local g = A.games.gate.obj
  g:newGame(); g.db.best = nil
  local s = g.s
  if g:IsLive() then return 'live before a wave' end
  for w = 1, 3 do
    g:nextWave(); g:OnPause()
    if g:IsLive() ~= true then return 'not live in a wave' end
    s.spawnQueue, s.enemies = {}, {}
    g:OnUpdate(0.05)
    if g:IsLive() then return 'live between waves' end
    if g.db.best ~= w then return 'wave ' .. w .. ' held, best kept: ' .. tostring(g.db.best) end
  end
  g:nextWave(); s.lives = 1
  s.enemies = { { id = 999, kind = 'footman', d = D.TOTAL - 0.1, hp = 9, max = 9, dots = {} } }
  g:OnUpdate(0.05)
  if not s.done or g.db.best ~= 3 or g:IsLive() then return 'the end: ' .. tostring(s.done) .. ' ' .. tostring(g.db.best) end
  return 'ok'
end
-- towers and enemies used again carry nothing over
function GVIEWS()
  local g = A.games.gate.obj
  g:newGame()
  local s = g.s
  s.gold = 99999
  g.pick = 5; clickCell(g, 3, 3)
  local t = s.towers[1]
  D.upgrade(s, t); D.upgrade(s, t); g:refresh()
  local v = g.tviews[t]
  A.Kit.tween(v.glow, 5, function(f) v.glow:SetVertexColor(1, 0.5, 0.15, 0.8) end)
  g:sell()
  g.pick = 1; clickCell(g, 5, 5)
  local w = g.tviews[s.towers[1]]
  if w ~= v then return 'the sold tower\\'s frame is not used again' end
  if A.Kit.tweens[v.glow] or not v:IsShown() then return 'a tower frame keeps its old glow' end
  A.Kit.tick(1)
  if v:GetAlpha() ~= 1 then return 'a tower frame stays faded' end
  s.wave = 5
  for round = 1, 2 do
    s.enemies = {}
    for i, kind in ipairs({ 'footman', 'runner', 'knight', 'champion' }) do s.enemies[i] = { id = round * 100 + i, kind = kind, d = 40 * i, hp = 1e9, max = 1e9, dots = {} } end
    g:OnUpdate(0.01)
    for _, e in ipairs(s.enemies) do
      local ev = g.eviews[e.id]
      if not ev:IsShown() or math.abs(ev:GetWidth() - D.KINDS[e.kind].size * 2) > 0.01 or ev.hp:GetWidth() < ev:GetWidth() - 0.5 then return 'a ' .. e.kind .. ' is drawn wrong' end
    end
  end
  return 'ok'
end
`, '=gscreen');
const screen = String(host.call('GSCREEN'));
console.log('mouse and New game: ' + screen);
if (screen !== 'ok') fail += 'mouse and New game: ' + screen + '\n';
const gb = String(host.call('GBEST'));
console.log('best and live: ' + gb);
if (gb !== 'ok') fail += 'best and live: ' + gb + '\n';
const views = String(host.call('GVIEWS'));
console.log('tower and enemy frames: ' + views);
if (views !== 'ok') fail += 'tower and enemy frames: ' + views + '\n';

// frames are never freed in the game: from one game to the next the number of objects stops growing
const made = [];
host.run(`
local A = __ADDON_NS
local D = A.GateRules
function GSHORT(n)   -- a few towers and three waves
  local g = A.games.gate.obj
  g:newGame()
  local s = g.s
  s.gold = 5000
  for i, p in ipairs({ { 3, 3 }, { 5, 5 }, { 5, 7 }, { 8, 5 }, { 10, 5 }, { 12, 5 }, { 3, 1 }, { 6, 7 } }) do g.pick = 1 + i % 5; clickCell(g, p[1], p[2]) end
  for w = 1, n do s.wave = math.max(s.wave, 3); g:nextWave(); local k = 0; while s.running and not s.done and k < 4000 do k = k + 1; g:OnUpdate(1 / 30) end end
end
`, '=gshort');
for (let i = 1; i <= 6 && !host.errors.length; i++) { host.call('GSHORT', 3); made.push(host.nodes.size); }
console.log('objects after each game: ' + made.join(' '));
if (made[5] - made[2] > 15) fail += 'the number of objects keeps growing: ' + made.join(' ') + '\n';
host.run(`
local A = __ADDON_NS
local D = A.GateRules
function GNEW()
  local g = A.games.gate.obj
  local function fall(held)
    g:newGame()
    local s = g.s
    for w = 1, held do g:nextWave(); s.spawnQueue, s.enemies = {}, {}; g:OnUpdate(0.05) end
    g:nextWave(); s.lives = 1
    s.enemies = { { id = 999, kind = 'footman', d = D.TOTAL - 0.1, hp = 9, max = 9, dots = {} } }
    g:OnUpdate(0.05)
    if not s.done then error('should be over') end
    for _, k in ipairs({ '1', 'U', 'SPACE' }) do if g:OnKey(k) then error(k .. ' is taken when it is over') end end
    return g.banner:GetText():match('new best!') ~= nil
  end
  g.db.best = nil
  if fall(0) then return 'no wave held is called a new best' end
  if not fall(3) then return 'three waves, no "new best!": ' .. g.banner:GetText() end
  if fall(3) or fall(2) then return 'not more than before, but called a new best' end
  if not fall(4) or g.db.best ~= 4 then return 'four waves, no "new best!"' end
  g:newGame(); local s = g.s
  for w = 1, D.WAVES do g:nextWave(); s.spawnQueue, s.enemies = {}, {}; g:OnUpdate(0.05) end
  return (s.won and g.banner:GetText():match('new best!') and g.banner:GetStringWidth() < 600) and 'ok' or 'all held: ' .. g.banner:GetText()
end
function GDATA()
  local pct = A.CURSE_ELEMENTS_PCT or 10
  for i, T in ipairs(D.TOWERS) do
    local c = A.CAST[T.key]
    if T.dot and (T.dot.ticks ~= c.ticks or T.dot.every ~= c.every or T.dot.tick ~= c.tick or T.dot == c) then return T.key .. ': not the ticks of A.CAST' end
    if T.curse then
      if math.abs(T.curse * 100 - pct) > 1e-9 or not T.note:find(' ' .. pct .. '%% more') then return 'the curse is not ' .. pct .. '%' end
      local tip = A.games.gate.obj:towerTip(i)[3][1]
      if pct == 10 and tip ~= '+10% damage taken (level 2: 15%, level 3: 21%)' then return tip end
    end
  end
  -- a whole Corruption on one enemy, tick by tick
  local s = D.new(); s.wave = 1
  D.build(s, 3, 3, 1)
  s.enemies = { { id = 1, kind = 'footman', d = 90, hp = 1e6, max = 1e6, dots = {} } }
  D.update(s, 0.01); s.towers = {}
  for i = 1, 400 do s.enemies[1].d = 90; D.update(s, 0.05) end
  local c = A.CAST.corruption
  return math.abs(1e6 - s.enemies[1].hp - c.tick * c.ticks) < 0.01 and 'ok' or 'a whole Corruption did ' .. (1e6 - s.enemies[1].hp)
end
`, '=gnew');
{ const r = String(host.call('GNEW')); console.log('new best: ' + r); if (r !== 'ok') fail += 'new best: ' + r + '\n'; }
{ const r = String(host.call('GDATA')); console.log('the numbers of the DoTs and the curse: ' + r); if (r !== 'ok') fail += 'the numbers of the DoTs and the curse: ' + r + '\n'; }
host.run(`
-- the tooltips promise what the towers do: Immolate and Corruption only take an enemy without theirs
function GTIPS()
  local g = __ADDON_NS.games.gate.obj
  local D, K, C = __ADDON_NS.GateRules, __ADDON_NS.Kit, __ADDON_NS.CAST
  local function tip(i) local t = {}; for _, l in ipairs(g:towerTip(i)) do t[#t + 1] = l[1] end; return table.concat(t, ' / ') end
  local im, co, sb = tip(4), tip(3), tip(2)
  local ticks = function(c) return c.ticks .. ' ticks of ' .. K.num(c.tick) .. ', one every ' .. c.every .. ' s' end
  if im:match('damage every') or not im:find(K.num(D.TOWERS[4].hit) .. ' damage, then ' .. ticks(C.immolate), 1, true) or not im:match('one Immolate per enemy') then return im end
  if not co:find(ticks(C.corruption), 1, true) or not co:match('One Corruption per enemy') then return co end
  if not sb:match('damage every 3 s') then return sb end
  -- and so it is: two Immolate towers, one enemy in range for a whole Immolate: one hit and its ticks
  local s = D.new(); s.wave, s.gold = 1, 9999
  D.build(s, 4, 3, 1); D.build(s, 4, 3, 3)
  s.enemies = { { id = 1, kind = 'footman', d = 90, hp = 1e6, max = 1e6, dots = {} } }
  for i = 1, 298 do s.enemies[1].d = 90; D.update(s, 0.05) end
  local done, want = 1e6 - s.enemies[1].hp, D.TOWERS[4].hit + (C.immolate.ticks - 1) * C.immolate.tick
  return math.abs(done - want) < 0.01 and 'ok' or 'two Immolate towers did ' .. done .. ', not ' .. want
end
`, '=texts');
// the text about the picked tower ends above the Upgrade and Sell buttons
host.run("function GINFO(i) local g = __ADDON_NS.games.gate.obj; if i == 1 then __ADDON_NS.open('gate'); g:newGame() end; g:OnKey(tostring(i)); return g.info.__id end; function GUP() return __ADDON_NS.games.gate.obj.upBtn.__id end");
for (let i = 1; i <= 6; i++) {
  const n = host.node(host.call('GINFO', i)); host.layout();
  const s = host.effScale(n), up = host.node(host.call('GUP')).rect, m = host.measureNode(n, n.rect.w / s);
  if (n.rect.b + n.rect.h - (m.h + 2 * m.lines) * s < up.b + up.h) fail += 'tower ' + i + ': its text runs into the buttons (' + m.lines + ' lines)\n';
}
{ const r = String(host.call('GTIPS')); console.log('what the tooltips promise: ' + r); if (r !== 'ok') fail += 'what the tooltips promise: ' + r + '\n'; }
for (const n of host.nodes.values()) if (n.kind === 'font' && n.vis && n.text && /\bnil\b|NaN/.test(n.parsed.plain)) fail += 'text: ' + n.parsed.plain + '\n';
if (host.errors.length) { console.log('FAIL: Lua error\n' + host.errors.join('\n')); process.exit(1); }
if (fail) { console.log('FAIL:\n' + fail); process.exit(1); }
console.log('OK');
