// Plays Higher or Lower with a bot that knows the answer most of the time, through the buttons (clicked like a mouse).
// Fails on Lua errors, a covered button, "nil" on screen, a pair of cards too close to call, or a card without a number.
// The best streak must be saved after every right guess (the page can be closed any time), and "new best!" at the end
// must mean better than before this streak.
// The card whose number was just shown never comes straight back.
//   node tools/check-higher.js [games=30] [first game=0]   (split: "10 0", "10 10" and "10 20" side by side play the same 30 games)
const { boot } = require('./host.js');
const GAMES = +process.argv[2] || 30, FIRST = +process.argv[3] || 0;
const host = boot();
host.run(`
local A = __ADDON_NS
local H = A.HigherLowerRules
function CLICK(b)
  local top = __web.topAt(b.__id)
  if top ~= b.__id then error('button covered by another frame: ' .. tostring(b.label and b.label:GetText()), 2) end
  b:Click()
end
function HBOT()
  local g = A.games.higher.obj
  if g.overlay:IsShown() then CLICK(g.overlay.go); return 'start' end
  local s = g.s
  if s.last or g.wait then return 'wait' end
  assert(type(s.left.value) == 'number' and type(s.right.value) == 'number', 'card without a number')
  local gap = math.abs(s.left.value - s.right.value) / math.max(s.left.value, s.right.value)
  assert(gap > H.TOPICS[s.topic].gap * 0.99, 'cards too close to call: ' .. s.left.title .. ' / ' .. s.right.title)
  local up = s.right.value >= s.left.value
  if math.random() < 0.1 then up = not up end
  CLICK(up and g.higher or g.lower)
  return 'guess'
end
function HINFO() local g = A.games.higher.obj; return (g.s and g.s.streak or 0) .. ' ' .. (g.s and g.s.topic or '-') end
function HOVER() return A.games.higher.obj.overlay:IsShown() end
function HSIZES() local t = {}; for _, k in ipairs(H.TOPIC_ORDER) do t[#t + 1] = k .. ' ' .. #H.pool(k) end; return table.concat(t, ', ') end
-- saved best, streak, is the end shown, does it say new best
function HBEST() local g = A.games.higher.obj; return string.format('%d %d %s %s', g.db.best or 0, g.s and g.s.streak or 0, tostring(g.overlay:IsShown()), tostring((g.overlay.body:GetText() or ''):find('new best!', 1, true) ~= nil)) end
`, '=hbot');
host.run('__ADDON_NS.open("higher")');
const streaks = [], bad = new Set(), lost = [];
let news = 0;
for (let g = 0; g < GAMES && !host.errors.length; g++) {
  host.run('math.randomseed(' + (900 + FIRST + g) + ')');
  let started = false;
  const before = +String(host.call('HBEST')).split(' ')[0];
  for (let i = 0; i < 400 && !host.errors.length; i++) {
    if (started && host.call('HOVER')) break;
    const what = host.call('HBOT');
    host.advance(0.6);
    if (what === 'guess') started = true;
    const [best, streak] = String(host.call('HBEST')).split(' ');
    if (started && +best !== Math.max(before, +streak)) lost.push('game ' + (g + 1) + ': streak ' + streak + ', saved best ' + best + ' (before: ' + before + ')');
    for (const n of host.nodes.values()) if (n.kind === 'font' && n.vis && n.text && /\bnil\b|NaN|inf/.test(n.parsed.plain)) bad.add(n.parsed.plain);
  }
  const [, streak, over, isNew] = String(host.call('HBEST')).split(' ');
  if (over !== 'true' || (isNew === 'true') !== (+streak > before)) lost.push('game ' + (g + 1) + ' ended with streak ' + streak + ', best before ' + before + ', "new best!" ' + isNew);
  if (isNew === 'true') news++;
  streaks.push(+String(host.call('HINFO')).split(' ')[0]);
}
// Demonic Brand has its own picture, not the pet's
host.run(`
local A = __ADDON_NS
function HBRAND()
  local n = 0
  for _, x in ipairs(A.HigherLowerRules.pool('spell')) do if x.title == 'Demonic Brand' then n = n + 1; if x.icon ~= A.TALENTS.demonicBrand.spell then return 'has the icon ' .. tostring(x.icon) end end end
  return n > 0 and 'ok' or 'is not among the cards'
end
function HBACK(n)
  local s, back, topics = A.HigherLowerRules.new(7), 0, 0
  for i = 1, n do
    local left, topic = s.left, s.topic
    A.HigherLowerRules.guess(s, s.right.value >= s.left.value and 'higher' or 'lower')
    A.HigherLowerRules.advance(s)
    if s.topic == topic and s.right == left then back = back + 1 end
    if s.topic ~= topic then topics = topics + 1 end
    if s.right == s.left or s.right.value == s.left.value then return 'two equal cards' end
  end
  return topics < n / (A.HigherLowerRules.PER_TOPIC * 1.3) and 'topics change too seldom: ' .. topics or topics > n / A.HigherLowerRules.PER_TOPIC * 1.3 and 'topics change too often: ' .. topics or back .. ' came back'
end
`, '=hbrand');
const brand = String(host.call('HBRAND'));
if (brand !== 'ok') { console.log('FAIL: Demonic Brand ' + brand); process.exit(1); }
const back = String(host.call('HBACK', 8000));
console.log('of 8000 cards, the one just shown: ' + back);
if (back !== '0 came back') { console.log('FAIL: cards just shown: ' + back); process.exit(1); }
if (host.errors.length) { console.log('FAIL: Lua error\n' + host.errors.join('\n')); process.exit(1); }
if (lost.length) { console.log('FAIL: the best streak\n  ' + lost.slice(0, 8).join('\n  ')); process.exit(1); }
if (!news || news === streaks.length) { console.log('FAIL: "new best!" after ' + news + ' of ' + streaks.length + ' games'); process.exit(1); }
if (bad.size) { console.log('FAIL: text the game would not show:\n  ' + [...bad].join('\n  ')); process.exit(1); }
console.log(streaks.length + ' games, bot (90% right) streak avg ' + (streaks.reduce((a, b) => a + b, 0) / streaks.length).toFixed(1) + '; cards per topic: ' + host.call('HSIZES'));
console.log('OK');
