// Ritual of Summoning: a bot with a perfect memory repeats the sequence (clicking the runes, the way a player does)
// for 15 rounds - each round one longer; a wrong rune breaks it and the best is kept; presses while the sequence is
// shown are ignored; leaving and coming back mid-sequence shows it again.
// Also: the best is kept after every round done, not only when it breaks; a pause while the sequence is shown shows it
// again from the start; IsLive only while it is shown; "new best!" only for a longer ritual than any before; the arrows and
// numbers are the player's own keys while no ritual is on.
//   node tools/check-ritual.js
const { boot } = require('./host.js');
const host = boot();
host.run(`
local A = __ADDON_NS
local R = A.RitualRules
function CLICK(b) local top = __web.topAt(b.__id); if top ~= b.__id then error('covered', 2) end; b:GetScript('OnMouseDown')(b) end
function RPLAY(rounds)
  local g = A.games.ritual.obj
  g:play()
  local s = g.s
  local early = 0
  -- a press during the show does nothing
  CLICK(g.runes[1]); if s.at ~= 0 or s.done then early = 1 end
  for r = 1, rounds do
    local guard = 0
    while s.phase ~= 'repeat' and guard < 2000 do guard = guard + 1; g:OnUpdate(1 / 30) end
    if r == 3 then __ADDON_NS.open(nil); __ADDON_NS.open('ritual') end
    while s.phase ~= 'repeat' and guard < 4000 do guard = guard + 1; g:OnUpdate(1 / 30) end
    if #s.seq ~= r then return 'length ' .. #s.seq .. ' in round ' .. r end
    for _, i in ipairs(s.seq) do CLICK(g.runes[i]) end
  end
  while s.phase ~= 'repeat' do g:OnUpdate(1 / 30) end
  local wrong = (s.seq[1] % 4) + 1
  CLICK(g.runes[wrong])
  return string.format('%s %d %d %d', tostring(s.done), s.round, A.db('ritual').best or 0, early)
end
`, '=rbot');
host.run('__ADDON_NS.open("ritual")'); host.layout();
let fail = '';
const r = String(host.call('RPLAY', 15)).split(' ');
console.log('15 rounds repeated, then a wrong rune: ' + r.join(' '));
if (r[0] !== 'true' || r[1] !== '16' || r[2] !== '15' || r[3] !== '0') fail += 'play: ' + r.join(' ') + '\n';
host.run(`
local A = __ADDON_NS
function RBEST()
  local g = A.games.ritual.obj
  g.db.best = nil; g.s = nil
  if g:IsLive() then return 'live before the start' end
  g:play()
  local s = g.s
  local function show() local n = 0; while s.phase ~= 'repeat' do n = n + 1; if n > 3000 then error('never shown') end; if g:IsLive() ~= true then error('not live while shown') end; g:OnUpdate(1 / 30) end; return n / 30 end
  for r = 1, 4 do
    show()
    if g:IsLive() then return 'live while repeating' end
    for _, i in ipairs(s.seq) do g:press(i) end
    if g.db.best ~= r then return 'round ' .. r .. ' done, best kept: ' .. tostring(g.db.best) end
  end
  local whole = show()
  for _, i in ipairs(s.seq) do g:press(i) end
  while s.phase ~= 'show' do g:OnUpdate(1 / 30) end
  for i = 1, 60 do g:OnUpdate(1 / 30) end
  for k = 1, 3 do g:OnPause() end
  if #s.seq ~= 6 or s.done then return 'the pause changed the round' end
  if show() < whole - 0.4 then   -- (the one before had 0.5 s of waiting in front)
    return 'not shown again from the start after a pause' end
  g:press(s.seq[1])
  g:OnPause()
  if s.phase ~= 'repeat' or s.at ~= 1 then return 'a pause while repeating changed something' end
  g:press(s.seq[2] % 4 + 1)
  return (s.done and g.db.best == 5 and not g:IsLive()) and 'ok' or 'the end: best ' .. tostring(g.db.best)
end
`, '=rbest');
const rb = String(host.call('RBEST'));
console.log('best kept, paused: ' + rb);
if (rb !== 'ok') fail += 'best kept, paused: ' + rb + '\n';
host.run(`
local A = __ADDON_NS
function RNEW()
  local g = A.games.ritual.obj
  local function own() for _, k in ipairs({ '1', '4', 'UP', 'DOWN', 'LEFT', 'RIGHT' }) do if g:OnKey(k) then return k end end end
  local function ritual(rounds)
    g:play()
    local s = g.s
    for r = 1, rounds + 1 do
      while s.phase ~= 'repeat' do if not g:OnKey('UP') then error('the arrows are not used in a ritual') end; g:OnUpdate(1 / 30) end
      if r <= rounds then for _, i in ipairs(s.seq) do g:press(i) end else g:press(s.seq[1] % 4 + 1) end
    end
    return g.phaseT:GetText():match('new best!') ~= nil
  end
  g.db.best = nil; g.s = nil
  if own() then return own() .. ' is taken before the start' end
  if ritual(0) then return 'nothing kept is called a new best' end
  if own() then return own() .. ' is taken when it is over' end
  if not ritual(3) then return 'three runes, no "new best!": ' .. g.phaseT:GetText() end
  if ritual(3) or ritual(2) then return 'not longer than before, but called a new best' end
  return (ritual(4) and g.db.best == 4) and 'ok' or 'four runes, no "new best!"'
end
`, '=rnew');
{ const r = String(host.call('RNEW')); console.log('new best, own keys: ' + r); if (r !== 'ok') fail += 'new best, own keys: ' + r + '\n'; }
host.run(`
function ONE()
  local db, def = __ADDON_NS.db('ritual'), __ADDON_NS.games.ritual
  local keep = db.best
  db.best = 1; local a = def.bestLine(); db.best = 2; local b = def.bestLine(); db.best = keep
  return (a == 'Best: 1 rune' and b == 'Best: 2 runes') and 'ok' or a .. ', ' .. b
end
`, '=texts');
{ const r = String(host.call('ONE')); console.log('one rune, two runes: ' + r); if (r !== 'ok') fail += 'one rune, two runes: ' + r + '\n'; }
for (const n of host.nodes.values()) if (n.kind === 'font' && n.vis && n.text && /\bnil\b|NaN/.test(n.parsed.plain)) fail += 'text: ' + n.parsed.plain + '\n';
if (host.errors.length) { console.log('FAIL: Lua error\n' + host.errors.join('\n')); process.exit(1); }
if (fail) { console.log('FAIL:\n' + fail); process.exit(1); }
console.log('OK');
