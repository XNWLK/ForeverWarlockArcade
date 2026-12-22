// Type to Cast: a bot types the falling words (lowest first, a letter every 0.1 s) at every speed; then an idle
// player (three words reach the ground: the fight ends early), wrong letters, running out of mana (the spell fizzles),
// and damage-over-time spells being worth less late in the fight. Through the game's own key handler.
// Also: IsLive; Stop; Bane of Agony's build-up; the curse as the sim has it; the picker's best; the letter buttons of a
// touch screen (nothing covers them or lies under them, the same game played by tapping only).
//   node tools/check-typing.js
const { boot } = require('./host.js');
const host = boot();
host.run(`
local A = __ADDON_NS
local Y = A.TypingRules
function TPLAY(speed, every)
  local g = A.games.typing.obj
  g.speedIndex = speed
  g:play()
  local s = g.s
  local step, acc, guard = 1 / 60, 0, 0
  while not s.done and guard < 20000 do
    guard = guard + 1
    acc = acc + step
    if every and acc >= every then
      acc = 0
      local w = s.target
      if not w then for _, x in ipairs(s.words) do if not w or x.y < w.y then w = x end end end
      if w then g:OnKey(w.letters:sub(w.pos + 1, w.pos + 1)) end
    end
    g:OnUpdate(step)
  end
  return string.format('%.0f %d %d %d %.1f %d', s.damage, s.cast, s.lives, s.wrong, s.t, s.maxCombo)
end
function TRULES()
  local out = {}
  out[#out + 1] = (Y.damage('corruption', 60) > Y.damage('corruption', 5)) and 'dot ok' or 'dot BAD'
  out[#out + 1] = (math.abs(Y.damage('shadowBolt', 1) - Y.damage('shadowBolt', 60)) < 0.01) and 'direct ok' or 'direct BAD'
  local c, r = A.CAST.baneOfAgony, A.SPELLS.baneOfAgony.ramp or {}
  local six = 0
  for k = 1, 6 do six = six + c.tick * (r[k] or 99) end
  out[#out + 1] = (math.abs(Y.damage('baneOfAgony', 12.5) - six) < 0.01 and math.abs(Y.damage('baneOfAgony', 60) - c.tick * c.ticks) < 0.01) and 'build-up ok' or 'build-up BAD'
  local q = Y.new(2, 5)
  local function cast(key) local w = { key = key, letters = 'X', name = 'X', x = 0, y = 0, width = 0 }; q.words[#q.words + 1] = w; q.damage = 0; Y.cast(q, w); return q.damage end
  local plain = cast('shadowBolt'); cast('curseOfElements')
  out[#out + 1] = (A.CURSE_ELEMENTS_PCT and math.abs(cast('shadowBolt') / plain - 1 - A.CURSE_ELEMENTS_PCT / 100) < 1e-6) and 'curse ok' or 'curse BAD'
  local s = Y.new(2, 5)
  local w = Y.spawn(s)
  s.mana = 0
  for c in w.letters:gmatch('.') do Y.type(s, c) end
  out[#out + 1] = (w.key == 'lifeTap' and s.mana > 0 or s.damage == 0) and 'oom ok' or 'oom BAD'
  Y.type(s, 'Q'); Y.type(s, 'Q')
  out[#out + 1] = s.wrong == 2 and 'wrong ok' or ('wrong BAD ' .. s.wrong)
  return table.concat(out, ' ')
end
`, '=tbot');
host.run('__ADDON_NS.open("typing")');
let fail = '';
for (let sp = 1; sp <= 3 && !host.errors.length; sp++) {
  host.run('math.randomseed(' + sp + ')');
  const [dmg, cast, lives, wrong, t, combo] = String(host.call('TPLAY', sp, 0.1)).split(' ').map(Number);
  console.log('speed ' + sp + ': typist ' + Math.round(dmg / 60) + ' DPS, ' + cast + ' spells, lives left ' + lives + ', wrong ' + wrong + ', best combo ' + combo);
  if (!(dmg > 0 && cast > 10 && t >= 60 && wrong === 0)) fail += 'speed ' + sp + ': typist ' + [dmg, cast, lives, wrong, t].join(' ') + '\n';
}
const idle = String(host.call('TPLAY', 2, null)).split(' ').map(Number);
console.log('idle: lives ' + idle[2] + ', the fight ended at ' + idle[4] + ' s');
if (!(idle[2] === 0 && idle[4] < 60)) fail += 'idle player: ' + idle.join(' ') + '\n';
const rules = String(host.call('TRULES'));
console.log('rules: ' + rules);
if (/BAD/.test(rules)) fail += 'rules: ' + rules + '\n';
host.run(`
local A = __ADDON_NS
function LIVE()
  local g = A.games.typing.obj
  g.s = nil
  if g:IsLive() then return 'live before the start' end
  g:play(); g:OnPause()
  if g:IsLive() ~= true then return 'not live while playing' end
  g.s.done = true
  return g:IsLive() and 'live when over' or 'ok'
end
`, '=live');
host.run(`
local A = __ADDON_NS
function STOP()
  local g = A.games.typing.obj
  if not g.Stop then return 'no Stop' end
  g.db.best = { nil, 5 }
  g.speedIndex = 2
  g:play()
  for _ = 1, 200 do g:OnUpdate(0.05) end
  g.s.damage = 1e7
  g:Stop()
  if g:IsLive() then return 'still live' end
  if g.db.best[2] ~= 5 then return 'the stopped fight was recorded' end
  if next(g.views) then return 'words left on the board' end
  if not g.start:IsShown() or g.start.label:GetText() ~= 'Play' or not g.speedBtns[1]:IsEnabled() or not g.idle:GetText():find('Type the spells') then return 'not the start screen' end
  g:OnUpdate(0.05); g:Stop()
  g:play()
  return g:IsLive() and g.s.damage == 0 and 'ok' or 'no new fight'
end
function BESTS()
  local d, out = A.db('typing'), {}
  local line = A.games.typing.bestLine
  for _, b in ipairs({ { nil, 900, 25 }, { 100 }, { 100, 90, 412.4 }, {} }) do d.best = b; out[#out + 1] = line() end
  d.best = nil
  out[#out + 1] = line()
  return table.concat(out, ' | ')
end
local function rect(b) local s = b:GetEffectiveScale(); return b:GetLeft() * s, b:GetBottom() * s, b:GetRight() * s, b:GetTop() * s end
function PADSHOWN() local g = A.games.typing.obj; return tostring(g.pad ~= nil and g.pad:IsVisible() and true or false) end
-- every letter once, on top, in the window, on nothing else of the game
function PAD()
  local g = A.games.typing.obj
  if not g.keys then return 'no letter buttons' end
  local list = { board = g.board, start = g.start }
  for k, b in pairs(g.keys) do list[k] = b end
  local wl, wb, wr, wt = rect(WarlockArcadeFrame)
  for i = 0, 25 do if not g.keys[string.char(65 + i)] then return 'no ' .. string.char(65 + i) end end
  for k, b in pairs(list) do
    if k ~= 'board' and b:IsVisible() and __web.topAt(b.__id) ~= b.__id then return k .. ' is covered' end
    local l, bo, r, t = rect(b)
    if l < wl or bo < wb or r > wr or t > wt then return k .. ' is outside the window' end
    for k2, b2 in pairs(list) do
      local l2, bo2, r2, t2 = rect(b2)
      if k < k2 and l < r2 - 0.1 and l2 < r - 0.1 and bo < t2 - 0.1 and bo2 < t - 0.1 then return k .. ' and ' .. k2 .. ' overlap' end
    end
  end
  return 'ok'
end
-- the middle of a letter button in page points, and the next letter to type
function KEYAT(k) local l, b, r, t = rect(A.games.typing.obj.keys[k]); return (l + r) / 2 .. ' ' .. (b + t) / 2 end
function NEXT() local s, w = A.games.typing.obj.s; w = s.target; if not w then for _, x in ipairs(s.words) do if not w or x.y < w.y then w = x end end end; return s.done and 'done' or w and w.letters:sub(w.pos + 1, w.pos + 1) or '' end
function TAPRESULT() local s = A.games.typing.obj.s; return string.format('%d %d %d', s.cast, s.wrong, s.typed) end
`, '=tnew');
const stop = String(host.call('STOP'));
console.log('stop: ' + stop);
if (stop !== 'ok') fail += 'stop: ' + stop + '\n';
const bests = String(host.call('BESTS'));
console.log('the picker\'s best: ' + bests);
if (bests !== 'Best: 900 (Normal) | Best: 100 (Easy) | Best: 412 (Hard) | Play | Play') fail += 'the picker\'s best: ' + bests + '\n';
if (host.call('PADSHOWN') !== 'false') fail += 'letter buttons without a touch\n';
host.run('__ADDON_NS.games.typing.obj:Stop(); __ADDON_NS.touch = true'); host.advance(0.1); host.layout();
const pad = String(host.call('PAD'));
console.log('letter buttons: ' + pad);
if (pad !== 'ok') fail += 'letter buttons: ' + pad + '\n';
else {
  // a fight played with a finger only: every press goes to whatever is under it
  host.run('math.randomseed(5); __ADDON_NS.games.typing.obj:play()');
  for (let n = 0; n < 900; n++) {
    host.advance(0.1, 0.05);
    const k = String(host.call('NEXT'));
    if (k === 'done') break;
    if (!k) continue;
    const [x, y] = String(host.call('KEYAT', k)).split(' ').map(Number), id = host.hitTest(x, y);
    if (id) { host.script(id, 'OnMouseDown', 'LeftButton'); host.script(id, 'OnMouseUp', 'LeftButton'); host.script(id, 'OnClick', 'LeftButton'); }
  }
  const [cast, wrong, typed] = String(host.call('TAPRESULT')).split(' ').map(Number);
  console.log('played by tapping: ' + cast + ' spells, ' + typed + ' letters, ' + wrong + ' wrong');
  if (!(cast > 10 && wrong === 0)) fail += 'played by tapping: ' + cast + ' spells, ' + wrong + ' wrong letters\n';
}
const live = String(host.call('LIVE'));
console.log('live: ' + live);
if (live !== 'ok') fail += 'live: ' + live + '\n';
for (const n of host.nodes.values()) if (n.kind === 'font' && n.vis && n.text && /\bnil\b|NaN/.test(n.parsed.plain)) fail += 'text: ' + n.parsed.plain + '\n';
if (host.errors.length) { console.log('FAIL: Lua error\n' + host.errors.join('\n')); process.exit(1); }
if (fail) { console.log('FAIL:\n' + fail); process.exit(1); }
console.log('OK');
