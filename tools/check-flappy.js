// Flappy Imp: a bot flies through the gaps (flaps whenever it sinks below the middle of the next gap) and must pass
// many pillars; a player who never flaps falls into the lava; the same seed and flaps give the same flight (fixed
// step); scores, soul shards and the best are kept; no Lua errors. Flaps go through the game's own key handler.
// Also: Space (or a click) mashed at the crash does not wipe the result; pillars are drawn with frames used again; IsLive;
// with no flight on only Enter and Space are used; the bests are kept while the flight goes on.
//   node tools/check-flappy.js
const { boot } = require('./host.js');
const host = boot();
host.run(`
local A = __ADDON_NS
local F = A.FlappyRules
function FPLAY(bot, limit, seed, botUntil)
  local g = A.games.flappy.obj
  g:play(true)
  if seed then g.s = F.new(seed) end
  local s = g.s
  g:OnKey('SPACE')
  local guard = 0
  while not s.done and guard < 200000 and s.score < (limit or 999) do
    guard = guard + 1
    if bot and s.score < (botUntil or 999) then
      local target
      for _, p in ipairs(s.pillars) do if p.x + F.PW > F.X - F.R then target = p.mid; break end end
      target = (target or F.H / 2) - 18
      if s.y < target and s.vy < 60 then g:OnKey('SPACE') end
    end
    g:OnUpdate(1 / 60)
  end
  return string.format('%d %d %.2f %s %d', s.score, s.shards, s.t, tostring(s.done), A.db('flappy').best or 0)
end
`, '=fbot');
host.run('__ADDON_NS.open("flappy")');
let fail = '';
const [score, shards, , , best] = String(host.call('FPLAY', true, 60, 2)).split(' ').map(Number);
console.log('bot: ' + score + ' pillars, ' + shards + ' soul shards');
if (score < 30) fail += 'the bot passed only ' + score + ' pillars\n';
if (!shards) fail += 'no soul shard collected\n';
const idle = String(host.call('FPLAY', false, 999)).split(' ');
console.log('no flaps: ' + idle[0] + ' pillars, fell after ' + idle[2] + ' s');
if (idle[3] !== 'true' || +idle[0] !== 0 || +idle[2] > 3) fail += 'a player who never flaps: ' + idle.join(' ') + '\n';
const a = String(host.call('FPLAY', true, 25, 777)), b = String(host.call('FPLAY', true, 25, 777));
if (a.split(' ').slice(0, 3).join(' ') !== b.split(' ').slice(0, 3).join(' ')) fail += 'the same flight came out different: ' + a + ' / ' + b + '\n';
// a flight that ends (the bot stops flapping after 12): the best is kept
host.run('__ADDON_NS.db("flappy").best = nil');
const end = String(host.call('FPLAY', true, 999, 5, 12)).split(' ').map(Number);
console.log('a flight that ends at ' + end[0] + ': best ' + end[4]);
if (end[4] !== end[0] || end[0] < 12) fail += 'best not kept: ' + end.join(' ') + '\n';
host.run(`
local A = __ADDON_NS
local F = A.FlappyRules
function DIE(g) g:play(true); g:OnKey('SPACE'); g.s.y, g.s.vy = F.LAVA + F.R + 1, -500; g:OnUpdate(0.05); if not g.s.done then error('should be over') end end
function FLIVE()
  local g = A.games.flappy.obj
  g:play(true); g:OnPause()
  if g:IsLive() then return 'live before the first flap' end
  g:OnKey('SPACE')
  if g:IsLive() ~= true then return 'not live in flight' end
  DIE(g)
  return g:IsLive() and 'live when over' or 'ok'
end
-- a frame used again looks like its pillar: soul shard or not, and shown
function FVIEWS()
  local g = A.games.flappy.obj
  g:play(true)
  g.s = F.new(12)
  g:OnKey('SPACE')
  for i = 1, 4000 do
    local s = g.s
    s.y, s.vy = F.H / 2, 0
    for _, p in ipairs(s.pillars) do if p.x < F.X + 60 and p.x + F.PW > F.X - 40 then s.y = p.mid end end
    g:OnUpdate(1 / 120)
    if s.done then return 'crashed' end
    local n = 0
    for _, p in ipairs(s.pillars) do
      local v = g.views[p]
      if not v or not v:IsShown() or v.shard:IsShown() ~= p.shard or v:GetAlpha() ~= 1 then return 'a pillar is drawn wrong' end
      n = n + 1
    end
    for _ in pairs(g.views) do n = n - 1 end
    if n ~= 0 then return 'views left over' end
  end
  return 'ok'
end
`, '=fdie');

// the keys that are mashed when it ends: nothing for about 0.6 s, then they start again; Enter starts at once
host.run(`
function MASH(key)
  local g = __ADDON_NS.games.flappy.obj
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
const live = String(host.call('FLIVE'));
console.log('live: ' + live);
if (live !== 'ok') fail += 'live: ' + live + '\n';
const views = String(host.call('FVIEWS'));
console.log('pillar frames: ' + views);
if (views !== 'ok') fail += 'pillar frames: ' + views + '\n';

// frames are never freed in the game: after a few rounds the number of objects stops growing
const made = [];
for (let i = 1; i <= 7 && !host.errors.length; i++) { host.call('FPLAY', true, 20, i); made.push(host.nodes.size); }
console.log('objects after each flight: ' + made.join(' '));
if (made[6] - made[3] > 15) fail += 'the number of objects keeps growing: ' + made.join(' ') + '\n';
host.run(`
-- with no round on, the walking keys go on to the game and start nothing
function KEYS()
  local g = __ADDON_NS.games.flappy.obj
  local function dead(when)
    local s = g.s
    for _, k in ipairs({ 'UP', 'W', 'A', 'S', 'D', 'DOWN' }) do
      if g:OnKey(k) then return k .. ' is taken ' .. when end
      if g.OnKeyUp then g:OnKeyUp(k) end
      if g.s ~= s or g:IsLive() then return k .. ' starts a round ' .. when end
    end
  end
  for _, k in ipairs({ 'SPACE', 'ENTER' }) do
    g:play(true)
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

function BEST()
  local g = __ADDON_NS.games.flappy.obj
  local F = __ADDON_NS.FlappyRules
  g.db.best, g.db.bestShards = nil, nil; g:play(true); g.s = F.new(2)
  local s = g.s
  g:OnKey('SPACE')
  local n = 0
  while s.score < 12 and not s.done and n < 5000 do
    n = n + 1
    for _, p in ipairs(s.pillars) do if p.x + F.PW > F.X - F.R then s.y, s.vy = p.mid, 0; break end end
    g:OnUpdate(1 / 60)
    if (g.db.best or 0) ~= s.score or (g.db.bestShards or 0) ~= s.shards then return s.score .. ' pillars and ' .. s.shards .. ' shards, kept: ' .. tostring(g.db.best) .. ' and ' .. tostring(g.db.bestShards) end
  end
  if s.shards == 0 or s.done then return 'the test flight went wrong' end
  s.y, s.vy = F.LAVA + F.R, -500; g:OnUpdate(0.05)
  if not s.done or g.idle2:GetText() ~= 'New best!' then return 'no "New best!" at the end: ' .. g.idle2:GetText() end
  g.db.best = 50; DIE(g)
  return (g.db.best == 50 and g.idle2:GetText() == 'Best: 50') and 'ok' or 'a worse flight: ' .. g.idle2:GetText()
end
`, '=fround');
{ const r = String(host.call('KEYS')); console.log('keys with no flight on: ' + r); if (r !== 'ok') fail += 'keys with no flight on: ' + r + '\n'; }
{ const r = String(host.call('BEST')); console.log('bests kept as it goes: ' + r); if (r !== 'ok') fail += 'bests kept as it goes: ' + r + '\n'; }
host.run(`
function ONE()
  local db, def = __ADDON_NS.db('flappy'), __ADDON_NS.games.flappy
  local keep = db.best
  db.best = 1; local a = def.bestLine(); db.best = 2; local b = def.bestLine(); db.best = keep
  return (a == 'Best: 1 pillar' and b == 'Best: 2 pillars') and 'ok' or a .. ', ' .. b
end
`, '=texts');
{ const r = String(host.call('ONE')); console.log('one pillar, two pillars: ' + r); if (r !== 'ok') fail += 'one pillar, two pillars: ' + r + '\n'; }
for (const n of host.nodes.values()) if (n.kind === 'font' && n.vis && n.text && /\bnil\b|NaN/.test(n.parsed.plain)) fail += 'text: ' + n.parsed.plain + '\n';
if (host.errors.length) { console.log('FAIL: Lua error\n' + host.errors.join('\n')); process.exit(1); }
if (fail) { console.log('FAIL:\n' + fail); process.exit(1); }
console.log('OK');
