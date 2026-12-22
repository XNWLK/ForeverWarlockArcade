// Fel Runner: a bot jumps the fire and the hounds and ducks the bats (through the game's key handler) and must run far;
// a short tap jumps lower than holding the key; a runner that does nothing crashes early; the same keys give the same
// run (fixed steps); the best is kept.
// Also: Space (or a click) mashed at the crash does not wipe the result; a pause lets go of the keys without costing the
// run (a jump goes on, a runner under a bat stands up after it); things are drawn with frames used again; IsLive.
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
  for _, k in ipairs({ 'SPACE', 'UP', 'W' }) do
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
for (const n of host.nodes.values()) if (n.kind === 'font' && n.vis && n.text && /\bnil\b|NaN/.test(n.parsed.plain)) fail += 'text: ' + n.parsed.plain + '\n';
if (host.errors.length) { console.log('FAIL: Lua error\n' + host.errors.join('\n')); process.exit(1); }
if (fail) { console.log('FAIL:\n' + fail); process.exit(1); }
console.log('OK');
