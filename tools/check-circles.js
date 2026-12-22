// Plays Soul Circles at every speed with a bot that points at each circle and clicks on time, follows the ball of
// every slider (cast) to the end - and with mistakes: late clicks, missed circles, letting go early, losing the ball.
// Checks: a perfect run deals exactly the rotation's damage, mistakes cost damage, the chart stays on the board with
// no circle on top of the one before it, the keys can be changed (and swap), no Lua errors, no "nil" on screen.
// Also: letting go just after each cast and clicking the next one is a perfect run; a pause in the middle of a held cast
// costs nothing and leaves nothing held; Ctrl and Alt cannot be bound (a saved one falls back); two fingers on the board;
// Stop ends a song without a result or record; the picker's line is the highest best.
//   node tools/check-circles.js
const { boot } = require('./host.js');
const host = boot();
host.run(`
local A = __ADDON_NS
local O = A.CircleRules
local g
BOTX, BOTY = -999, -999
function CSONG()
  local out = {}
  for sp = 1, 3 do
    local s = O.newSong(sp)
    local bad, close, sliders = 0, 0, 0
    for i, o in ipairs(s.objs) do
      local m = s.r
      if o.x < m or o.x > O.W - m or o.y < m or o.y > O.H - m then bad = bad + 1 end
      if o.slider then sliders = sliders + 1; if o.ex < m or o.ex > O.W - m or o.ey < m or o.ey > O.H - m then bad = bad + 1 end end
      local p = s.objs[i - 1]
      if p then
        local px, py = p.slider and p.ex or p.x, p.slider and p.ey or p.y
        if (o.x - px) ^ 2 + (o.y - py) ^ 2 < (s.r * 1.5) ^ 2 then close = close + 1 end
      end
    end
    out[#out + 1] = string.format('%d %d %d %d', #s.objs, sliders, bad, close)
  end
  return table.concat(out, ',')
end
-- mistakes: 0 = perfect, else the share of circles clicked late, missed, let go early, or the ball lost
function CPLAY(speed, mistakes)
  g = A.games.circles.obj
  g.cursorOnBoard = function() return BOTX, BOTY end
  g.speedIndex = speed
  g:play()
  local s = g.s
  local plan = {}
  for i, o in ipairs(s.objs) do
    local r = math.random()
    plan[i] = mistakes == 0 and 'ok' or (r < mistakes and 'miss' or r < mistakes * 2 and 'late' or r < mistakes * 3 and 'early' or r < mistakes * 4 and 'lose' or 'ok')
  end
  local step = 1 / 120
  local guard, holding = 0, nil
  while not s.done and guard < 100000 do
    guard = guard + 1
    -- point at the next circle a little before its time, or follow the ball of the slider being held
    local tx, ty
    if holding then
      local p = plan[holding.i]
      tx, ty = O.ball(holding, s.t)
      if p == 'lose' and s.t > holding.t + holding.len * 0.4 then tx, ty = tx + 200, ty end
      if s.active ~= holding then
        g:release(holding.key2); holding = nil
      elseif p == 'early' and s.t > holding.t + holding.len * 0.3 then g:release(holding.key2); holding = nil
      end
    end
    for i = s.first, #s.objs do
      local o = s.objs[i]
      if o.t > s.t + 0.3 then break end
      if not o.judged then
        local p = plan[i]
        local at = o.t + (p == 'late' and 0.1 or 0)
        if not holding then tx, ty = o.x, o.y end
        if p ~= 'miss' and s.t >= at - step / 2 then
          BOTX, BOTY = o.x, o.y
          -- the other key than the one held
          local key = (holding and holding.key2 == 'Z') and 'X' or 'Z'
          if g.keys[1] ~= 'Z' then key = (holding and holding.key2 == g.keys[1]) and g.keys[2] or g.keys[1] end
          g:OnKey(key)
          if o.slider and o.judged and o.judged ~= 'miss' then
            if holding then g:release(holding.key2) end
            o.key2 = key; holding = o
          else g:OnKeyUp(key) end
          tx, ty = BOTX, BOTY
        end
        break
      end
    end
    if tx then BOTX, BOTY = tx, ty end
    g:OnUpdate(step)
  end
  if holding then g:release(holding.key2) end
  return string.format('%.3f %.3f %d %d %d %d %d %d', s.damage, s.perfect, s.counts.perfect, s.counts.good, s.counts.meh, s.counts.miss, s.counts.interrupted, s.maxCombo)
end
function CKEYS(i, key) local g = A.games.circles.obj; g.s.done = true; g:openKeys(); g:startBinding(i); g:OnKey(key); local r = table.concat(g.keys, ',') .. '|' .. (g.db.keys and table.concat(g.db.keys, ',') or 'none'); return r end
function CDEFAULTS() local g = A.games.circles.obj; g.db.keys = nil; g:loadKeys(); g:closeKeys(); return table.concat(g.keys, ',') end
`, '=cbot');
host.run('__ADDON_NS.open("circles")');
let fail = '';
const songs = String(host.call('CSONG')).split(',');
songs.forEach((x, i) => {
  const [n, sl, bad, close] = x.split(' ').map(Number);
  console.log('speed ' + (i + 1) + ': ' + n + ' circles, ' + sl + ' sliders, ' + bad + ' off the board, ' + close + ' on top of the one before');
  if (bad) fail += 'speed ' + (i + 1) + ': ' + bad + ' circles off the board\n';
  if (close) fail += 'speed ' + (i + 1) + ': ' + close + ' circles on top of the one before\n';
});
for (let sp = 1; sp <= 3 && !host.errors.length; sp++) {
  host.run('math.randomseed(' + sp + ')');
  const p = String(host.call('CPLAY', sp, 0)).split(' ').map(Number);
  if (Math.abs(p[0] - p[1]) > 0.01 || p[3] + p[4] + p[5] + p[6] > 0) fail += 'speed ' + sp + ': a perfect run dealt ' + p[0] + ' of ' + p[1] + ' (' + p.slice(2).join('/') + ')\n';
  const r = String(host.call('CPLAY', sp, 0.06)).split(' ').map(Number);
  if (!(r[0] < r[1] && r[5] > 0 && r[6] > 0)) fail += 'speed ' + sp + ': mistakes did not cost anything ' + r.join(' ') + '\n';
  console.log('speed ' + sp + ': perfect ' + Math.round(p[0] / 120) + ' DPS (combo ' + p[7] + '); with mistakes ' + Math.round(r[0] / 120) + ' DPS (' + r[2] + ' perfect, ' + r[3] + ' good, ' + r[4] + ' meh, ' + r[5] + ' miss, ' + r[6] + ' interrupted)');
}
// keys: Q for key 1, then X (taken by key 2) for key 1 swaps them; a run with the new keys still plays
let k = String(host.call('CKEYS', 1, 'Q'));
if (k !== 'Q,X|Q,X') fail += 'key 1 to Q: ' + k + '\n';
k = String(host.call('CKEYS', 2, 'Q'));
if (k !== 'X,Q|X,Q') fail += 'key 2 to Q should swap: ' + k + '\n';
host.run('math.randomseed(9)');
const q = String(host.call('CPLAY', 2, 0)).split(' ').map(Number);
if (Math.abs(q[0] - q[1]) > 0.01) fail += 'a perfect run with keys X,Q dealt ' + q[0] + ' of ' + q[1] + '\n';
if (String(host.call('CDEFAULTS')) !== 'Z,X') fail += 'defaults\n';
console.log('keys: changed and swapped, a run with X / Q is perfect too');
host.run(`
local A = __ADDON_NS
local O = A.CircleRules
function CRELEASER(speed)
  local g = A.games.circles.obj
  g.cursorOnBoard = function() return BOTX, BOTY end
  g.speedIndex = speed; g:play()
  local s = g.s
  local i, up = 1, nil
  while not s.done do
    local o = s.objs[i]
    -- 20 ms after the tail the button is up, 40 ms later it is down for the next one
    -- (60 ms late is a Good, 80%: worse than that and something other than the timing was punished)
    if up and s.t >= up then g:release('MOUSE'); up = nil end
    local p = s.objs[i - 1]
    local at = o and math.max(o.t, p and p.slider and p.t + p.len + 0.06 or 0)
    if o and not up and s.t >= at then
      BOTX, BOTY = o.x, o.y; g:press('MOUSE'); up = o.t + math.max(o.len, 0.03) + 0.02; i = i + 1
    elseif s.active then BOTX, BOTY = O.ball(s.active, s.t) end
    g:OnUpdate(1 / 240)
  end
  return string.format('%.1f %d %d', O.pct(s), s.counts.miss, s.counts.interrupted)
end
function CPAUSE()
  local g = A.games.circles.obj
  g.s = nil
  if g:IsLive() then return 'live before a song' end
  g.cursorOnBoard = function() return BOTX, BOTY end
  g.speedIndex = 2; g:play()
  local s = g.s
  if g:IsLive() ~= true then return 'not live in a song' end
  local o
  for _, x in ipairs(s.objs) do if x.slider then o = x; break end; x.judged = 'miss' end
  while s.t < o.t do g:OnUpdate(1 / 120) end
  BOTX, BOTY = o.x, o.y
  g:press('Z')
  for i = 1, 5 do g:OnUpdate(1 / 120) end
  if s.active ~= o then return 'no cast held' end
  for i = 1, 3 do g:OnPause() end
  if next(g.held) or s.down ~= 0 then return 'something is still held' end
  BOTX, BOTY = -999, -999                 -- the cursor went to the Paused overlay
  g:release('Z')
  g:press('MOUSE'); g:release('MOUSE')    -- and a click there
  while s.t < o.t + o.len do g:OnUpdate(1 / 120) end
  if s.counts.interrupted > 0 or not o.finished or math.abs(s.damage - o.dmg) > 0.01 then return 'the pause cost the cast' end
  s.done = true
  return g:IsLive() and 'live when over' or 'ok'
end
`, '=crelease');
for (let sp = 1; sp <= 3 && !host.errors.length; sp++) {
  const [pct, miss, inter] = String(host.call('CRELEASER', sp)).split(' ').map(Number);
  console.log('speed ' + sp + ', letting go after every cast: ' + pct + '%, ' + miss + ' miss, ' + inter + ' interrupted');
  if (pct < 80 || miss || inter) fail += 'speed ' + sp + ': letting go after every cast: ' + [pct, miss, inter].join(' ') + '\n';
}
const cp = String(host.call('CPAUSE'));
console.log('paused in a held cast: ' + cp);
if (cp !== 'ok') fail += 'paused in a held cast: ' + cp + '\n';
host.run(`
local A = __ADDON_NS
local O = A.CircleRules
function BESTLINE()
  local def, db = __ADDON_NS.games.circles, __ADDON_NS.db('circles')
  local keep, out = db.best, {}
  for _, b in ipairs({ { nil, 900, 25 }, { 300, 200, 100 }, { [3] = 1234.4 }, { 100, 100 }, {} }) do db.best = b; out[#out + 1] = def.bestLine() end
  db.best = nil; out[#out + 1] = def.bestLine()
  db.best = keep
  local r = table.concat(out, ' | ')
  return r == 'Best: 900 (Normal) | Best: 300 (Easy) | Best: 1,234 (Hard) | Best: 100 (Normal) | Play | Play' and 'ok' or r
end

function NOCTRL()
  local g = A.games.circles.obj
  g.s = nil; g.db.keys = nil; g:loadKeys(); g:openKeys(); g:startBinding(1)
  for _, k in ipairs({ 'LCTRL', 'RCTRL', 'LALT', 'RALT' }) do
    if not g:OnKey(k) or g.keys[1] ~= 'Z' or g.db.keys then return k .. ' was bound' end
    if g.binding ~= 1 or not g.keysPanel.msg:GetText():match('Ctrl and Alt') then return 'no message, or no longer waiting for a key' end
  end
  g:OnKey('LSHIFT')
  if g.keys[1] ~= 'LSHIFT' or g.keysPanel.msg:GetText() ~= '' then return 'Shift is not bound after it' end
  local function saved(...) g.db.keys = { ... }; g:loadKeys(); return table.concat(g.keys, ',') end
  local a, b, c = saved('LCTRL', 'X'), saved('LALT', 'Z'), saved('Q', 'Z')
  g.db.keys = nil; g:loadKeys(); g:closeKeys()
  if a ~= 'Z,X' then return 'a saved Ctrl: ' .. a end
  if b ~= 'X,Z' then return 'a saved Alt, Z on key 2: ' .. b end
  return c == 'Q,Z' and 'ok' or 'good saved keys changed: ' .. c
end
local function song()   -- two casts right after each other
  local g = A.games.circles.obj
  g.cursorOnBoard = function() return BOTX, BOTY end
  g.speedIndex = 2; g:play()
  local s = g.s
  local function o(i, t, x) return { i = i, num = i, key = 'shadowBolt', t = t, len = 1, dmg = 100, slider = true, need = 0.8, x = x, y = 200, ex = x + 100, ey = 200 } end
  s.objs = { o(1, 0.5, 100), o(2, 1.35, 350) }
  s.length = 4
  return g, s
end
function STOP()
  local g, s = song()
  g.db.best = { 0.1, 0.1, 0.1 }
  BOTX, BOTY = 100, 200
  while s.t < 0.5 do g:OnUpdate(1 / 120) end
  g:press('MOUSE'); while s.t < 1.32 do BOTX = O.ball(s.objs[1], s.t); g:OnUpdate(1 / 120) end
  if s.damage ~= 100 or not next(g.views) then return 'the test song went wrong' end
  g:Stop()
  if g:IsLive() or g.s then return 'still on' end
  if g.db.best[2] ~= 0.1 then return 'a stopped song was recorded' end
  if next(g.views) or next(g.held) or not g.start:IsShown() or g.start.label:GetText() ~= 'Play' or g.idle:GetText() == '' or not g.keysBtn:IsEnabled() then return 'not back at the start screen' end
  for _, p in ipairs(g.pop.list) do if p.on then return 'a text is left on the board' end end
  g:release('MOUSE'); g:Stop(); g:OnUpdate(0.05)
  g:play(); if not g:IsLive() or g.s.t ~= 0 or g.s.down ~= 0 then return 'the next song does not start fresh' end
  g.s.done = true; local d = g.s; g:Stop()
  return g.s == d and 'ok' or 'Stop throws a finished result away'
end
-- one finger holds a cast, the next one taps the following circle before the first is up; both are the same board
function TWOFINGERS()
  local g, s = song()
  local b = g.board
  local a, z = s.objs[1], s.objs[2]
  BOTX, BOTY = 100, 200
  while s.t < 0.5 do g:OnUpdate(1 / 120) end
  b:GetScript('OnMouseDown')(b, 'LeftButton')
  while s.t < 1.35 do if s.active then BOTX = O.ball(a, s.t) end; g:OnUpdate(1 / 120) end
  BOTX = 350; b:GetScript('OnMouseDown')(b, 'LeftButton')
  if s.active ~= z then return 'the second finger does not count while the first is down' end
  b:GetScript('OnMouseUp')(b, 'LeftButton')
  while s.t < 1.6 do BOTX = O.ball(z, s.t); g:OnUpdate(1 / 120) end
  if s.active ~= z or s.counts.interrupted > 0 then return 'lifting the first finger lets go of the second cast' end
  b:GetScript('OnMouseUp')(b, 'LeftButton')
  if s.active or s.counts.interrupted ~= 1 or s.down ~= 0 or next(g.held) then return 'lifting the last finger does not let go' end
  s.done = true
  return 'ok'
end
`, '=cround');
{ const r = String(host.call('BESTLINE')); console.log('line in the picker: ' + r); if (r !== 'ok') fail += 'line in the picker: ' + r + '\n'; }
{ const r = String(host.call('NOCTRL')); console.log('Ctrl and Alt: ' + r); if (r !== 'ok') fail += 'Ctrl and Alt: ' + r + '\n'; }
{ const r = String(host.call('STOP')); console.log('Stop: ' + r); if (r !== 'ok') fail += 'Stop: ' + r + '\n'; }
{ const r = String(host.call('TWOFINGERS')); console.log('two fingers: ' + r); if (r !== 'ok') fail += 'two fingers: ' + r + '\n'; }
for (const n of host.nodes.values()) if (n.kind === 'font' && n.vis && n.text && /\bnil\b|NaN/.test(n.parsed.plain)) fail += 'text: ' + n.parsed.plain + '\n';
if (host.errors.length) { console.log('FAIL: Lua error\n' + host.errors.join('\n')); process.exit(1); }
if (fail) { console.log('FAIL:\n' + fail); process.exit(1); }
console.log('OK');
