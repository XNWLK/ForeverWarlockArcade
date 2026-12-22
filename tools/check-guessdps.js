// Guess the DPS: every question has its answer inside the slider; a spot-on guess gets 100, one a quarter of the
// slider away 0; the daily round is the same for a day. Plays rounds through the real controls: the slider dragged
// with the cursor, Left / Right, Lock it in.
// A round has every kind of question once and one of them twice, no question twice, no build's DPS twice. A daily begun
// with v0.2.37 (which picked its questions another way) goes on where it was; other started rounds begin again. The
// tile is under "Daily" and says whether today's round is still to play.
//   node tools/check-guessdps.js
const { boot } = require('./host.js');
const host = boot();
host.run(`
local A = __ADDON_NS
local Q = A.GuessDpsRules
function QPOOL()
  local out, bad = {}, 0
  for _, k in ipairs(Q.pool()) do
    out[#out + 1] = k.key .. '=' .. #k.list
    for _, x in ipairs(k.list) do if x.value < k.lo or x.value > k.hi then bad = bad + 1 end end
    if Q.points(k, k.list[1].value, k.list[1].value) ~= 100 then bad = bad + 1 end
    if Q.points(k, k.list[1].value + (k.hi - k.lo) / 4, k.list[1].value) ~= 0 then bad = bad + 1 end
  end
  return table.concat(out, ' ') .. '|' .. bad
end
function QDAILY() local a, b = Q.newRound(20750 * 613 + 17), Q.newRound(20750 * 613 + 17); for i = 1, 5 do if a.qs[i].item ~= b.qs[i].item then return 'different' end end; return 'same' end
function CLICK(b) local top = __web.topAt(b.__id); if top ~= b.__id then error('covered', 2) end; b:Click() end
local old = GetCursorPosition
function GetCursorPosition() if __CURX then return __CURX, __CURY end; return old() end
-- exact: drag the slider to the answer with the cursor; else push it all the way left with the keys
function QPLAY(exact)
  local g = A.games.guessdps.obj
  g:openPractice()
  local s = g.s
  for i = 1, 5 do
    local q = s.qs[s.at]
    local kind = Q.kindOf(q.kind)
    if exact then
      local f = (q.item.value - kind.lo) / (kind.hi - kind.lo)
      local sc = g.track:GetEffectiveScale()
      __CURX, __CURY = (g.track:GetLeft() + 700 * f) * sc, (g.track:GetBottom() + 8) * sc
      g.track:GetScript('OnMouseDown')(g.track)
      g:OnUpdate(0.02)
      g.track:GetScript('OnMouseUp')(g.track)
    else for k = 1, 120 do g:OnKey('LEFT') end end
    CLICK(g.lockBtn)
    CLICK(g.lockBtn)
  end
  return string.format('%s %d %s', tostring(s.done), s.total, g.msg:GetText())
end
`, '=qbot');
let fail = '';
const [pool, bad] = String(host.call('QPOOL')).split('|');
console.log('questions: ' + pool);
if (+bad) fail += bad + ' questions outside their slider or wrong points\n';
if (String(host.call('QDAILY')) !== 'same') fail += 'the daily round differs\n';
host.run('__ADDON_NS.open("guessdps")'); host.layout();
const ex = String(host.call('QPLAY', true));
console.log('spot-on round: ' + ex);
if (!/^true (49[0-9]|500) /.test(ex)) fail += 'a spot-on round: ' + ex + '\n';
const lo = String(host.call('QPLAY', false));
console.log('all-left round: ' + lo);
if (!/^true \d+ Round over/.test(lo) || +lo.split(' ')[1] > 300) fail += 'an all-left round: ' + lo + '\n';
host.run(`
local A = __ADDON_NS
local Q = A.GuessDpsRules
function ROUNDS(n)
  local five, kindsSeen = {}, 0
  for seed = 1, n do
    local r = Q.newRound(seed * 7919 + 3)
    local kinds, items, builds, left = {}, {}, {}, 0
    for i, q in ipairs(r.qs) do
      if i <= #Q.pool() and kinds[q.kind] then return 'round ' .. seed .. ': two ' .. q.kind .. ' before every kind was asked' end
      kinds[q.kind] = true
      if items[q.item] then return 'round ' .. seed .. ': the same question twice: ' .. q.item.title end
      items[q.item] = true
      if q.kind == 'dps' then if builds[q.item.title] then return 'round ' .. seed .. ': the DPS of ' .. q.item.title .. ' twice' end; builds[q.item.title] = true end
    end
    if #r.qs ~= Q.ROUND then return 'round ' .. seed .. ': ' .. #r.qs .. ' questions' end
    five[r.qs[1].kind], five[r.qs[5].kind .. '5'] = true, true
  end
  for _ in pairs(five) do kindsSeen = kindsSeen + 1 end
  return kindsSeen == 2 * #Q.pool() and 'ok' or 'the first or the last question is not of any kind'
end
function BRANDICON()
  local n = 0
  for _, x in ipairs(Q.kindOf('dmg').list) do if x.title == 'Demonic Brand' then n = n + 1; if x.icon ~= A.TALENTS.demonicBrand.spell then return 'Demonic Brand has the icon ' .. tostring(x.icon) end end end
  return n > 0 and 'ok' or 'no Demonic Brand'
end
function COMMIT() return A.SIM_COMMIT end
function TODAY(d) A.WarlockleRules.today = function() return math.floor(d) end end
function STATE()
  local g = A.games.guessdps.obj
  local o = {}
  for i, q in ipairs(g.s.qs) do o[i] = q.item.title .. ' ' .. q.item.sub end
  return #g.s.points .. ' ' .. g.s.at .. ' ' .. table.concat(o, '/')
end
function TILE()
  local g, def = A.games.guessdps.obj, A.games.guessdps
  A.WarlockleRules.today = function() return 20900 end
  g:openDaily()
  local before = def.bestLine()
  g:nudge(1); g:lock()
  local during = def.bestLine()
  for i = 1, 12 do if not g.s.done then g:lock() end end
  local after, total = def.bestLine(), g.s.total
  g:openPractice()
  local practice = def.bestLine()
  A.WarlockleRules.today = function() return 20901 end
  local nextDay = def.bestLine()
  if def.kind ~= 'daily' then return 'under "' .. def.kind .. '", not "daily"' end
  local want = 'Today: ' .. total .. (total == 1 and ' point' or ' points')
  return before == 'New round today' and during == before and after == want and practice == want and nextDay == before and 'ok' or table.concat({ before, during, after, practice, nextDay }, ' | ')
end
`, '=qnew');
const rounds = String(host.call('ROUNDS', 3000));
console.log('3000 rounds, every kind once and one twice: ' + rounds);
if (rounds !== 'ok') fail += rounds + '\n';
const icon = String(host.call('BRANDICON'));
if (icon !== 'ok') fail += icon + '\n';
const tile = String(host.call('TILE'));
console.log('the tile: ' + tile);
if (tile !== 'ok') fail += 'the tile: ' + tile + '\n';
// three days as v0.2.37 made them (read from that version; they hold as long as the sim data is that version's)
const V237 = {
  20809: 'dmg~Bane of Agony~in Incinerate Pandemic - its damage over the fight?~6243^dmg~Bane of Agony~in Wrack DS - its damage over the fight?~51881^dmg~Shadowburn~in Incinerate Pandemic - its damage over the fight?~12215^casts~Corruption~in Shadow Demo - how many casts?~9.1^casts~Corruption~in Fire Demo - how many casts?~9.2',
  20810: 'dps~Fire Demo~Human - how much DPS?~1080.9^dmg~Soul Fire~in Fire Demo - its damage over the fight?~18632^dmg~Searing Pain~in Shadow Demo - its damage over the fight?~14399^casts~Conflagrate~in Incinerate Pandemic - how many casts?~15.6^casts~Bane of Agony~in Incinerate DS - how many casts?~1.4',
  20811: 'weight~Incinerate Pandemic~how much DPS is 1% hit worth?~1.730737^dmg~Bane of Agony~in Incinerate DS - its damage over the fight?~3784^casts~Shadow Bolt~in Shadow Demo - how many casts?~45.2^weight~Wrack DS~how much DPS is 1 spell power worth?~0.8831^dmg~Lash of Pain~in Incinerate Pandemic - its damage over the fight?~1589',
};
const save = (day, qs) => ({ 'saved:WarlockArcade': 'WarlockArcadeDB = {games={guessdps={daily={day=' + day + ',s={at=3,daily=true,done=false,guesses={1,2},points={40,30},total=70,qs={' +
  qs.split('^').map(q => { const [k, t, s, v] = q.split('~'); return '{kind="' + k + '",item={icon=686,title="' + t + '",sub="' + s + '",value=' + v + '}}'; }).join(',') + '}}}}}}' });
const boots = [];
function resumed(day, qs) {
  const h = boot({ quiet: true, storage: save(day, qs) });
  boots.push(h);
  h.run('local A = __ADDON_NS\nA.WarlockleRules.today = function() return ' + day + ' end\n' + STATE_SRC, '=resume');
  h.run('__ADDON_NS.open("guessdps")');
  return String(h.call('STATE'));
}
const STATE_SRC = "function STATE()\n  local g = A.games.guessdps.obj\n  local o = {}\n  for i, q in ipairs(g.s.qs) do o[i] = q.item.title .. ' ' .. q.item.sub end\n  return #g.s.points .. ' ' .. g.s.at .. ' ' .. table.concat(o, '/')\nend";
if (String(host.call('COMMIT')) === '3d7bd8f') {
  for (const day in V237) {
    const want = '2 3 ' + V237[day].split('^').map(q => q.split('~')[1] + ' ' + q.split('~')[2]).join('/'), got = resumed(+day, V237[day]);
    if (got !== want) fail += 'the round of day ' + day + ' begun with v0.2.37 is gone: ' + got + '\n';
  }
  console.log('rounds begun with v0.2.37 go on: ' + Object.keys(V237).length + ' days');
} else console.log('SKIPPED: rounds begun with v0.2.37 (the sim data is newer than that version\'s; Q.daily237 can go)');
// any other started round is not today's: it begins again
{ const got = resumed(20809, V237[20810]); if (!got.startsWith('0 1 ')) fail += 'a round that is not today\'s went on: ' + got + '\n'; }
for (const h of boots) if (h.errors.length) fail += 'saved rounds: ' + h.errors.join('\n') + '\n';
for (const n of host.nodes.values()) if (n.kind === 'font' && n.vis && n.text && /\bnil\b|NaN/.test(n.parsed.plain)) fail += 'text: ' + n.parsed.plain + '\n';
if (host.errors.length) { console.log('FAIL: Lua error\n' + host.errors.join('\n')); process.exit(1); }
if (fail) { console.log('FAIL:\n' + fail); process.exit(1); }
console.log('OK');
