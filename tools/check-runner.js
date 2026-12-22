// Fel Runner: a bot jumps the fire and the hounds and ducks the bats (through the game's key handler) and must run far;
// a short tap jumps lower than holding the key; a runner that does nothing crashes early; the same keys give the same
// run (fixed steps); the best is kept.
// Also: Space (or a click) mashed at the crash does not wipe the result; a pause lets go of the keys without costing the
// run (a jump goes on, a runner under a bat stands up after it); things are drawn with frames used again; IsLive; a jump
// pressed up to 0.1 s before landing comes on landing (as high as one pressed there), not after a pause; Jump works while
// Duck is down, also with two fingers; with no run on only Enter and Space are used; the best is kept while running.
//   node tools/check-runner.js
const { boot } = require('./host.js');
const host = boot();
host.run(`
local A = __ADDON_NS
local R = A.RunnerRules
function RPLAY(bot, seed, limit)
  local g = A.games.runner.obj
  g:play(true)
  if seed then g.s = R.new(seed) end
  local s = g.s
  g:OnKey('SPACE'); g:OnKeyUp('SPACE')
  local guard, holding, ducking = 0, false, false
  while not s.done and guard < 400000 and s.dist < (limit or 1e9) do
    guard = guard + 1
    if bot then
      local nextOne
      for _, th in ipairs(s.things) do if th.kind ~= 'soul' and th.x + th.w > R.X - R.SIZE / 2 then nextOne = th; break end end
      local wantDuck, wantJump = false, false
      if nextOne then
        local gap = nextOne.x - (R.X + R.SIZE / 2)
        if nextOne.kind == 'bat' then wantDuck = gap < s.speed * 0.25
        else wantJump = gap < s.speed * 0.16 + 10 and gap > -nextOne.w end
      end
      if wantDuck ~= ducking then ducking = wantDuck; if wantDuck then g:OnKey('DOWN') else g:OnKeyUp('DOWN') end end
      if wantJump and not holding and R.onGround(s) and not s.duck then holding = true; g:OnKey('SPACE') end
      if holding and s.vy < 0 then holding = false; g:OnKeyUp('SPACE') end
    end
    g:OnUpdate(1 / 60)
  end
  return string.format('%s %.0f %d %d %d', tostring(s.done), s.dist / 10, s.souls, R.score(s), A.db('runner').best or 0)
end
function RJUMP(hold)
  local s = R.new(3)
  R.jump(s)
  local top = 0
  for i = 1, 120 do
    if not hold and i == 6 then R.release(s) end
    R.update(s, 1 / 120); top = math.max(top, s.y)
  end
  return top
end
`, '=rbot');
host.run('__ADDON_NS.open("runner")');
let fail = '';
for (let i = 1; i <= 3 && !host.errors.length; i++) {
  host.run('math.randomseed(' + i + ')');
  const [done, metres, souls] = String(host.call('RPLAY', true, null, 40000)).split(' ');
  console.log('bot ' + i + ': ' + metres + ' m, ' + souls + ' souls' + (done === 'true' ? ' (crashed)' : ''));
  if (+metres < 1500) fail += 'bot ' + i + ': only ' + metres + ' m\n';
}
const idle = String(host.call('RPLAY', false, 9)).split(' ');
console.log('no keys: crashed after ' + idle[1] + ' m');
if (idle[0] !== 'true' || +idle[1] > 200) fail += 'a runner that does nothing: ' + idle.join(' ') + '\n';
const tap = +host.call('RJUMP', false), hold = +host.call('RJUMP', true);
console.log('jump: tap ' + Math.round(tap) + ' px, hold ' + Math.round(hold) + ' px');
if (!(tap < hold * 0.8)) fail += 'a tap does not jump lower than holding\n';
const a = String(host.call('RPLAY', true, 4242, 8000)), b = String(host.call('RPLAY', true, 4242, 8000));
if (a.split(' ').slice(0, 3).join(' ') !== b.split(' ').slice(0, 3).join(' ')) fail += 'the same run came out different: ' + a + ' / ' + b + '\n';
host.run(`
local A = __ADDON_NS
local R = A.RunnerRules
function DIE(g) g:play(true); g:OnKey('SPACE'); g.s.y, g.s.vy = 0, 0; g.s.things = { { kind = 'hound', x = R.X - 10, y = 0, w = 54, h = 44 } }; g:OnUpdate(0.05); if not g.s.done then error('should be over') end end
function RPAUSE()
  local g = A.games.runner.obj
  g:play(true); g:OnPause()
  if g:IsLive() then return 'live before the first jump' end
  -- a full jump, paused on the way up
  local function top(pauses)
    g:play(true); g.s = R.new(3)
    g:OnKey('SPACE')
    local t = 0
    for i = 1, 60 do
      if i == 6 then for k = 1, pauses do g:OnPause() end end
      g:OnUpdate(1 / 120); t = math.max(t, g.s.y)
    end
    return t
  end
  local a, b = top(0), top(3)
  if g:IsLive() ~= true then return 'not live while running' end
  if math.abs(a - b) > 0.01 then return string.format('the pause cut the jump short: %.0f of %.0f', b, a) end
  -- ducking with nothing near: up at once
  g:play(true); g.s.next = 9999
  g:OnKey('DOWN'); g:OnUpdate(0.05)
  for k = 1, 3 do g:OnPause() end
  if g.s.duck then return 'Down is stuck after the pause' end
  -- ducking under a bat: stays down until it is past, then up
  g:play(true); g.s.next = 9999
  g:OnKey('DOWN'); g:OnUpdate(0.05)
  g.s.things = { { kind = 'bat', x = R.X - 10, y = 30, w = 44, h = 26 } }
  for k = 1, 3 do g:OnPause() end
  for i = 1, 120 do g:OnUpdate(1 / 120) end
  if g.s.done then return 'the pause stood the runner up into the bat' end
  if g.s.duck then return 'Down is stuck after the bat' end
  DIE(g)
  return g:IsLive() and 'live when over' or 'ok'
end
-- a frame used again has the size and the kind of its thing
function RVIEWS()
  local g = A.games.runner.obj
  g:play(true); g.s = R.new(8); g:OnKey('SPACE')
  for i = 1, 6000 do
    local s = g.s
    s.y, s.vy = 300, 0       -- over everything
    g:OnUpdate(1 / 120)
    local n = 0
    for _, th in ipairs(s.things) do
      local v = g.views[th]
      if not v or not v:IsShown() or math.abs(v:GetWidth() - th.w) > 0.01 or math.abs(v.glow:GetWidth() - 2 * th.w) > 0.01 or (v.icon ~= nil) ~= (th.kind == 'hound') or (v.wing ~= nil) ~= (th.kind == 'bat') then return 'a ' .. th.kind .. ' is drawn wrong' end
      n = n + 1
    end
    for _ in pairs(g.views) do n = n - 1 end
    if n ~= 0 then return 'views left over' end
  end
  return 'ok'
end
`, '=rdie');

// the keys that are mashed when it ends: nothing for about 0.6 s, then they start again; Enter starts at once
host.run(`
function MASH(key)
  local g = __ADDON_NS.games.runner.obj
  local out = {}
  for _, k in ipairs({ 'SPACE' }) do
    DIE(g)
    local s = g.s
    local held = 0
    while held < 0.5 do
      g:OnKey(k); if g.OnKeyUp then g:OnKeyUp(k) end
      if g.board:GetScript('OnMouseDown') then g.board:GetScript('OnMouseDown')(g.board, 'LeftButton') end
      if g.s ~= s then break end
      g:OnUpdate(0.05); held = held + 0.05
    end
    if g.s ~= s then out[#out + 1] = k .. ' wiped the result after ' .. string.format('%.2f', held) .. ' s BAD' end
    for i = 1, 4 do g:OnUpdate(0.05) end
    g:OnKey(k)
    if g.s == s then out[#out + 1] = k .. ' does not start again BAD' end
  end
  DIE(g)
  local s = g.s
  g:OnKey('ENTER')
  if g.s == s then out[#out + 1] = 'Enter does not start again at once BAD' end
  return #out > 0 and table.concat(out, ', ') or 'ok'
end
`, '=mash');
const mash = String(host.call('MASH'));
console.log('keys mashed at the end: ' + mash);
if (/BAD/.test(mash)) fail += 'keys mashed at the end: ' + mash + '\n';
const rp = String(host.call('RPAUSE'));
console.log('paused with keys held: ' + rp);
if (rp !== 'ok') fail += 'paused with keys held: ' + rp + '\n';
const views = String(host.call('RVIEWS'));
console.log('frames of the things: ' + views);
if (views !== 'ok') fail += 'frames of the things: ' + views + '\n';

// frames are never freed in the game: after a few rounds the number of objects stops growing
const made = [];
for (let i = 1; i <= 7 && !host.errors.length; i++) { host.call('RPLAY', true, 60 + i, 20000); made.push(host.nodes.size); }
console.log('objects after each run: ' + made.join(' '));
if (made[6] - made[3] > 15) fail += 'the number of objects keeps growing: ' + made.join(' ') + '\n';
host.run(`
-- with no round on, the walking keys go on to the game and start nothing
function KEYS()
  local g = __ADDON_NS.games.runner.obj
  local function dead(when)
    local s = g.s
    for _, k in ipairs({ 'UP', 'DOWN', 'LEFT', 'RIGHT', 'W', 'A', 'S', 'D' }) do
      if g:OnKey(k) then return k .. ' is taken ' .. when end
      if g.OnKeyUp then g:OnKeyUp(k) end
      if g.s ~= s or g:IsLive() then return k .. ' starts a round ' .. when end
    end
  end
  for _, k in ipairs({ 'SPACE', 'ENTER' }) do
    g:play(true); if g.idle:GetText():match('Up') then return 'the start text promises Up' end
    local r = dead('before the start')
    if r then return r end
    if not g:OnKey(k) or not g:IsLive() then return k .. ' does not start' end
    if not g:OnKey('W') then return 'W is not used in a round' end
    if g.OnKeyUp then g:OnKeyUp('W') end
    DIE(g)
    r = dead('right after the end')
    if r then return r end
    for i = 1, 20 do g:OnUpdate(0.05) end
    r = dead('after the end')
    if r then return r end
  end
  return 'ok'
end

local A = __ADDON_NS
local R = A.RunnerRules
function BEST()
  local g = A.games.runner.obj
  g.db.best = nil; g:play(true); g.s.next = 99999
  g:OnKey('SPACE'); g:OnKeyUp('SPACE')
  for i = 1, 90 do
    g:OnUpdate(1 / 30)
    if g.db.best ~= R.score(g.s) then return R.score(g.s) .. ' points, best kept: ' .. tostring(g.db.best) end
  end
  g.s.things = { { kind = 'hound', x = R.X - 10, y = 0, w = 54, h = 44 } }; g:OnUpdate(0.05)
  if not g.s.done or g.idle2:GetText() ~= 'New best!' then return 'no "New best!" at the end: ' .. g.idle2:GetText() end
  g.db.best = 99999; DIE(g)
  return (g.db.best == 99999 and g.idle2:GetText() == 'Best: 99999') and 'ok' or 'a worse run: ' .. g.idle2:GetText()
end
-- a run with nothing in the way, one full jump, then the second press 'before' seconds ahead of the landing, held for
-- 'held' seconds; returns how high the second jump goes. what: something done in between
function SECOND(before, held, what)
  local g = A.games.runner.obj
  g:play(true); g.s.next = 1e9
  local s = g.s
  local fly = 0
  g:OnKey('SPACE'); while fly == 0 or s.y > 0 do g:OnUpdate(1 / 120); fly = fly + 1 end
  g:OnKeyUp('SPACE')
  for i = 1, 30 do g:OnUpdate(1 / 120) end
  g:OnKey('SPACE')
  local top, landed, down, k = 0, false, nil, 0
  for i = 1, 240 do
    if i == 40 then g:OnKeyUp('SPACE') end
    if i == fly - math.floor(before * 120 + 0.5) + 1 then g:OnKey('SPACE'); down = i; if what then what(g) end end
    if down and i == down + math.floor(held * 120 + 0.5) then g:OnKeyUp('SPACE') end
    g:OnUpdate(1 / 120)
    if landed then top = math.max(top, s.y) elseif i > 5 and s.y <= 0 then landed = true end
  end
  return top
end
function GROUND(held)     -- the same tap on the ground
  local g = A.games.runner.obj
  g:play(true); g.s.next = 1e9
  g:OnKey('SPACE')
  local top = 0
  for i = 1, 200 do
    if i == 1 + math.floor(held * 120 + 0.5) then g:OnKeyUp('SPACE') end
    g:OnUpdate(1 / 120); top = math.max(top, g.s.y)
  end
  return top
end
function EARLY()
  local full, tap = RJUMP(true), RJUMP(false)
  local near = function(a, b) return math.abs(a - b) < 8 end
  for _, t in ipairs({ 0.02, 0.05, 0.095 }) do
    local h = SECOND(t, 0.5)
    if not near(h, full) then return string.format('pressed %.3f s before landing: %.0f px, a full jump is %.0f', t, h, full) end
  end
  local h = SECOND(0.09, 0.05)
  if not near(h, tap) then return string.format('a tap just before landing: %.0f px, a tap is %.0f', h, tap) end
  h = SECOND(0.05, 0.25)
  if not near(h, full) and h < full * 0.8 then return string.format('held over the landing: %.0f px', h) end
  -- let go just after the landing: as high as the same tap on the ground
  for _, held in ipairs({ 0.067, 0.1, 0.167 }) do for _, t in ipairs({ 0.02, 0.035, 0.05 }) do
    local want = GROUND(held)
    h = SECOND(t, held)
    if not near(h, want) then return string.format('a %.3f s tap pressed %.3f s before landing: %.0f px, on the ground %.0f', held, t, h, want) end
  end end
  h = SECOND(0.16, 0.5)
  if h > 0 then return string.format('pressed 0.16 s before landing still jumps %.0f px', h) end
  h = SECOND(0.09, 0.5, function(g) g:OnPause() end)
  if h > 0 then return 'a remembered jump comes by itself after a pause' end
  h = SECOND(0.09, 0.5, function(g) g:OnKey('DOWN') end)
  if h > 0 then return 'Down after the jump key does not count' end
  A.games.runner.obj:OnKeyUp('DOWN')
  return 'ok'
end
function DUCKJUMP()
  local g = A.games.runner.obj
  g:play(true); g.s.next = 1e9
  g:OnKey('SPACE'); g:OnKeyUp('SPACE'); for i = 1, 90 do g:OnUpdate(1 / 120) end
  local s = g.s
  local duck, jump = g.duckBtn, g.jumpBtn
  local function down(b) b:GetScript('OnMouseDown')(b, 'LeftButton') end
  local function up(b) b:GetScript('OnMouseUp')(b, 'LeftButton') end
  local function wait(n) for i = 1, n do g:OnUpdate(1 / 120) end end
  -- Duck down, Jump down, Duck up, Jump up
  down(duck); wait(10)
  local _, _, _, h = R.box(s)
  if h > R.SIZE / 2 then return 'does not duck' end
  down(jump); wait(4)
  _, _, _, h = R.box(s)
  if s.y <= 0 or h < R.SIZE / 2 then return 'no jump while Duck is down' end
  up(duck); wait(10); up(jump); wait(100)
  if s.duck or s.y > 0 or s.hold then return 'something is stuck after Duck and Jump' end
  -- Jump down, Duck down, Jump up, Duck up: lands ducking, up when Duck is let go
  down(jump); wait(10); down(duck); wait(10); up(jump); wait(80)
  _, _, _, h = R.box(s)
  if s.y > 0 or h > R.SIZE / 2 then return 'Duck held over the landing does not duck' end
  up(duck); wait(2)
  if s.duck then return 'Duck is stuck' end
  return 'ok'
end
`, '=rround');
{ const r = String(host.call('KEYS')); console.log('keys with no run on: ' + r); if (r !== 'ok') fail += 'keys with no run on: ' + r + '\n'; }
{ const r = String(host.call('BEST')); console.log('best kept as it goes: ' + r); if (r !== 'ok') fail += 'best kept as it goes: ' + r + '\n'; }
{ const r = String(host.call('EARLY')); console.log('a jump pressed just before landing: ' + r); if (r !== 'ok') fail += 'a jump pressed just before landing: ' + r + '\n'; }
{ const r = String(host.call('DUCKJUMP')); console.log('Duck and Jump at once: ' + r); if (r !== 'ok') fail += 'Duck and Jump at once: ' + r + '\n'; }
host.run(`
function STARTTEXT()   -- gone in the first frame of the run, however it was started
  local g = __ADDON_NS.games.runner.obj
  for _, how in ipairs({ 'jump', 'duck' }) do
    g:play(true)
    if g.idle:GetText() == '' then return 'no start text' end
    if how == 'jump' then g:OnKey('SPACE') else __ADDON_NS.RunnerRules.setDuck(g.s, true) end
    g:OnUpdate(1 / 60)
    if not g:IsLive() or g.idle:GetText() ~= '' or g.idle2:GetText() ~= '' then return 'started with ' .. how .. ', still there: ' .. g.idle:GetText() end
  end
  return 'ok'
end
`, '=texts');
{ const r = String(host.call('STARTTEXT')); console.log('start text: ' + r); if (r !== 'ok') fail += 'start text: ' + r + '\n'; }
for (const n of host.nodes.values()) if (n.kind === 'font' && n.vis && n.text && /\bnil\b|NaN/.test(n.parsed.plain)) fail += 'text: ' + n.parsed.plain + '\n';
if (host.errors.length) { console.log('FAIL: Lua error\n' + host.errors.join('\n')); process.exit(1); }
if (fail) { console.log('FAIL:\n' + fail); process.exit(1); }
console.log('OK');
