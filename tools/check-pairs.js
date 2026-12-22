// Grimoire Pairs: every board holds each picture exactly twice (no two pictures alike); a player who knows where every
// pair is finishes in exactly as many turns as there are pairs; a player with a perfect memory (turns unknown cards,
// remembers them) finishes every size; a miss turns back by itself; the best is kept. Clicks the real cards.
// A closed card never shows its face, however fast the clicks; New game, N and the sizes ask first while a board is played.
//   node tools/check-pairs.js
const { boot } = require('./host.js');
const host = boot();
host.run(`
local A = __ADDON_NS
local P = A.PairsRules
function CLICK(b) local top = __web.topAt(b.__id); if top ~= b.__id then error('card covered', 2) end; b:Click() end
function PBOARD()
  local bad = 0
  for size = 1, 3 do for seed = 1, 30 do
    local s = P.new(size, seed)
    local count = {}
    for _, c in ipairs(s.cards) do count[c.pic] = (count[c.pic] or 0) + 1 end
    for _, n in pairs(count) do if n ~= 2 then bad = bad + 1 end end
  end end
  return bad
end
function PPLAY(size, cheat)
  local g = A.games.pairs.obj
  g.size = size
  g:newGame()
  local s = g.s
  local seen, missBack = {}, 'none'
  local guard = 0
  local function wait(t) for i = 1, math.floor(t * 30) do g:OnUpdate(1 / 30); __ADDON_NS.Kit.tick(1 / 30) end end
  while not s.done and guard < 500 do
    guard = guard + 1
    local first, second
    if cheat then
      for i, c in ipairs(s.cards) do if not c.found then first = i; break end end
      for i, c in ipairs(s.cards) do if i ~= first and c.pic == s.cards[first].pic then second = i end end
    else
      -- a known pair not found yet; else the first unknown card, and its partner if known
      for i, c in ipairs(s.cards) do
        if not c.found and seen[i] then for j, d in ipairs(s.cards) do if j ~= i and not d.found and seen[j] and d.pic == c.pic then first, second = i, j end end end
        if first then break end
      end
      if not first then
        for i, c in ipairs(s.cards) do if not c.found and not seen[i] then first = i; break end end
      end
    end
    CLICK(g.views[first]); seen[first] = true
    if not second then
      for j, d in ipairs(s.cards) do if j ~= first and not d.found and seen[j] and d.pic == s.cards[first].pic then second = j end end
      if not second then for j, d in ipairs(s.cards) do if j ~= first and not d.found and not seen[j] then second = j; break end end end
    end
    CLICK(g.views[second]); seen[second] = true
    if #s.open == 2 and missBack == 'none' then wait(1.2); missBack = (#s.open == 0) and 'ok' or 'stuck' end
    wait(0.3)
  end
  local b = A.db('pairs').best and A.db('pairs').best[size]
  return string.format('%s %d %d %s %s', tostring(s.done), s.turns, s.pairs, missBack, b and tostring(b.turns) or 'none')
end
`, '=pbot');
host.run('__ADDON_NS.open("pairs")'); host.layout();
let fail = '';
const bad = +host.call('PBOARD');
if (bad) fail += bad + ' pictures not exactly twice\n';
for (let size = 1; size <= 3 && !host.errors.length; size++) {
  const c = String(host.call('PPLAY', size, true)).split(' ');
  if (c[0] !== 'true' || c[1] !== c[2]) fail += 'size ' + size + ': knowing every pair took ' + c[1] + ' turns for ' + c[2] + ' pairs\n';
  host.run('math.randomseed(' + size + ')');
  const m = String(host.call('PPLAY', size, false)).split(' ');
  console.log('size ' + size + ': ' + m[2] + ' pairs, perfect memory ' + m[1] + ' turns, a miss turned back: ' + m[3] + ', best kept: ' + m[4]);
  if (m[0] !== 'true') fail += 'size ' + size + ': the memory bot did not finish\n';
  if (m[3] !== 'ok') fail += 'size ' + size + ': a miss did not turn back (' + m[3] + ')\n';
  if (m[4] !== c[1]) fail += 'size ' + size + ': best should be the fewest turns (' + c[1] + '), is ' + m[4] + '\n';
}
// ---- fast clicks: three cards with every gap between them; when all is still, a face is up only on an open card ----
host.run(String.raw`
local A = __ADDON_NS
function PFAST(gap)
  local g = A.games.pairs.obj
  g.size = 1; g:newGame()
  local s, pick = g.s, { 1 }
  for i = 2, #s.cards do
    local new = true
    for _, p in ipairs(pick) do if s.cards[p].pic == s.cards[i].pic then new = false end end
    if new and #pick < 5 then pick[#pick + 1] = i end
  end
  local function wait(t) for _ = 1, math.floor(t * 100 + 0.5) do g:OnUpdate(0.01); A.Kit.tick(0.01) end end
  for _, i in ipairs(pick) do g.views[i]:Click(); wait(gap) end
  wait(0.4)
  local bad = {}
  for i, c in ipairs(s.cards) do if g.views[i].icon:IsShown() ~= (c.up or c.found or false) then bad[#bad + 1] = i .. (c.up and ' open but hidden' or ' closed but shown') end end
  return table.concat(bad, ', ')
end
`, '=pfast');
for (let gap = 0; gap <= 0.3; gap += 0.02) { const b = String(host.call('PFAST', gap)); if (b) fail += 'clicks ' + gap.toFixed(2) + ' s apart: card ' + b + '\n'; }
// ---- a board being played is not wiped by one press ----
host.run(String.raw`
local A = __ADDON_NS
local function obj() return A.games.pairs.obj end
function QSTART(size) local g = obj(); g.size = size; g:newGame(); QS = g.s; g:flip(1) end
function QNOW() local g = obj(); local l = {}; for i, b in ipairs(g.sizeBtns) do l[i] = b.label:GetText() end; return string.format('%s %d %s/%s', g.s == QS and 'kept' or 'new', g.s.size, g.newBtn.label:GetText(), table.concat(l, '/')) end
function QCLICK(which) local g = obj(); CLICK(which == 'new' and g.newBtn or g.sizeBtns[math.floor(which)], 'LeftButton') end
function QTURN() local g = obj(); g.s.done = true; QS = g.s end
`, '=qbot');
{
  const NAMES = 'Small/Medium/Large', now = () => String(host.call('QNOW'));
  const is = (want, what) => { if (now() !== want) fail += what + ': ' + now() + ' instead of ' + want + '\n'; };
  const n = () => { host.key('N', true); host.key('N', false); };
  host.call('QSTART', 1); host.layout();
  host.key('N', true); is('kept 1 Sure?/' + NAMES, 'N while playing');
  host.advance(1); host.key('N', true); is('kept 1 Sure?/' + NAMES, 'N held down'); host.key('N', false);
  host.advance(2.3); is('kept 1 New game/' + NAMES, 'three seconds later');
  n(); host.advance(0.5); n(); is('new 1 New game/' + NAMES, 'N twice');
  host.call('QSTART', 1); host.call('QCLICK', 'new'); is('kept 1 Sure?/' + NAMES, 'New game while playing');
  host.call('QCLICK', 'new'); is('new 1 New game/' + NAMES, 'New game twice');
  host.call('QSTART', 1); host.call('QCLICK', 2); is('kept 1 New game/Small/Sure?/Large', 'another size while playing');
  host.call('QCLICK', 'new'); is('kept 1 Sure?/' + NAMES, 'a size, then New game');
  host.call('QCLICK', 2); host.call('QCLICK', 2); is('new 2 New game/' + NAMES, 'the size twice');
  host.call('QSTART', 1); n(); host.run('__ADDON_NS.open(nil); __ADDON_NS.open("pairs"); __ADDON_NS.resume()'); is('kept 1 New game/' + NAMES, 'the question after leaving');
  n(); is('kept 1 Sure?/' + NAMES, 'N after coming back'); n();
  // the clock never stands still over a board that can be read: help or leaving covers it whole
  host.run('function QCOVER() local g = __ADDON_NS.games.pairs.obj; return tostring(g:IsLive()) .. " " .. tostring(g.pauseHides) .. " " .. tostring(__ADDON_NS.playing()) end', '=qcover');
  const cover = what => String(host.call('QCOVER')) === what ? '' : 'pause: ' + host.call('QCOVER') + ' instead of ' + what + '\n';
  host.run('__ADDON_NS.games.pairs.obj:newGame()'); fail += cover('false true true');
  host.call('QSTART', 1); fail += cover('true true true');
  host.run('__ADDON_NS.toggleHelp(); __ADDON_NS.toggleHelp()'); fail += cover('true true false');
  host.run('__ADDON_NS.resume()'); fail += cover('true true true');
  host.call('QSTART', 1); host.call('QTURN'); n(); is('new 1 New game/' + NAMES, 'N on a finished board');
}
for (const n of host.nodes.values()) if (n.kind === 'font' && n.vis && n.text && /\bnil\b|NaN/.test(n.parsed.plain)) fail += 'text: ' + n.parsed.plain + '\n';
if (host.errors.length) { console.log('FAIL: Lua error\n' + host.errors.join('\n')); process.exit(1); }
if (fail) { console.log('FAIL:\n' + fail); process.exit(1); }
console.log('OK');
