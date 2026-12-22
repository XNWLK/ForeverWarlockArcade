// Plays Shadow Pegs with a bot that aims at a random orange peg, through the game's own shoot function, frame by frame.
// Fails on Lua errors, a bolt that never comes down (stuck for 30 s), "nil" on screen; reports the damage.
// The best damage must be saved after every shot (the page can be closed any time), and "new best!" at the end must mean
// better than before this run.
// Aiming, with a cursor moved like the page does it: a tap or click shoots at that very point (not at the last one),
// holding and dragging aims until it is let go, a resting cursor leaves the arrow keys alone, a cursor beside or above the
// launcher aims to its own side.
//   node tools/check-pegs.js [games=6]
const { boot } = require('./host.js');
const GAMES = +process.argv[2] || 6;
const host = boot();
host.run(`
local A = __ADDON_NS
local P = A.PegsRules
function PBOT()
  local g = A.games.pegs.obj
  if g.overlay:IsShown() then g.overlay.go:Click(); return 'overlay' end
  local s = g.s
  if s.ball then return 'flying' end
  local targets = {}
  for _, p in ipairs(s.pegs) do if p.kind == 'orange' and not p.gone then targets[#targets + 1] = p end end
  local p = targets[math.random(1, math.max(1, #targets))] or s.pegs[1]
  P.aimAt(s, p.x + (math.random() - 0.5) * 30, p.y)
  g:shoot()
  return 'shot'
end
function PINFO() local s = A.games.pegs.obj.s; return string.format('%.0f %d %d %s %d %d', s.score, s.level, s.balls, tostring(s.over), s.orangeHit, #s.pegs) end
-- saved best, damage, is a bolt flying, which box is shown, does it say new best
function PBEST() local g = A.games.pegs.obj; return string.format('%.0f %.0f %s %s %s', g.db.best or 0, g.s and g.s.score or 0, tostring(g.s ~= nil and g.s.ball ~= nil), g.overlay:IsShown() and g.overlayKind or '-', tostring((g.overlay.body:GetText() or ''):find('new best!', 1, true) ~= nil)) end
function PAIM() return string.format('%.3f %s %d', A.games.pegs.obj.s.aim, tostring(A.games.pegs.obj.s.ball ~= nil), A.games.pegs.obj.s.balls) end
function PWANT(x, y) return string.format('%.3f', math.max(-3.05, math.min(-0.09, math.atan(y - (P.H - 28), x - P.W / 2)))) end
function PRECT() local b = A.games.pegs.obj.board; local s = b:GetEffectiveScale(); return string.format('%d %.6f %.6f %.6f', b.__id, b:GetLeft() * s, b:GetBottom() * s, s) end
-- orange pegs carry a dot, green ones a ring, purple and gone ones neither
function PMARKS()
  local g = A.games.pegs.obj; local bad = 0
  g.s.pegs[1].gone = true; g:drawPegs()
  for i, p in ipairs(g.s.pegs) do local t = g.pegTex[i]; if t.dot:IsShown() ~= (not p.gone and p.kind == 'orange') or t.ring:IsShown() ~= (not p.gone and p.kind == 'green') then bad = bad + 1 end end
  return bad
end
function PFRESH() local g = A.games.pegs.obj; g.s = P.new(5); g.overlay:Hide(); g.before = 0; g:drawPegs() end
`, '=pbot');
host.run('__ADDON_NS.open("pegs")');
const out = [], bad = new Set(), lost = [];
aiming();
let shots = 0;
for (let i = 0; i < GAMES && !host.errors.length; i++) {
  host.run('math.randomseed(' + (40 + i) + ')');
  let flying = 0, overlays = 0, wasFlying = false;
  const before = +String(host.call('PBEST')).split(' ')[0];
  for (let t = 0; t < 2000 && !host.errors.length; t += 0.05) {
    const w = host.call('PBOT');
    if (w === 'overlay') { overlays++; if (overlays > 1 && host.call('PINFO').endsWith('false') === false) {} }
    flying = w === 'flying' ? flying + 0.05 : 0;
    if (flying > 30) { host.errors.push('a bolt was in the air for 30 s: ' + host.call('PINFO')); break; }
    host.advance(0.05, 0.025);
    if (Math.round(t * 20) % 100 === 0) for (const n of host.nodes.values()) if (n.kind === 'font' && n.vis && n.text && /\bnil\b|NaN/.test(n.parsed.plain)) bad.add(n.parsed.plain);
    const info = String(host.call('PINFO')).split(' ');
    const [best, score, up, box, isNew] = String(host.call('PBEST')).split(' ');
    if (wasFlying && up === 'false') { shots++; if (+best !== Math.max(before, +score)) lost.push('game ' + (i + 1) + ': damage ' + score + ', saved best ' + best + ' (before: ' + before + ')'); }
    wasFlying = up === 'true';
    if (box === 'over' && (isNew === 'true') !== (+score > before)) lost.push('game ' + (i + 1) + ' ended with ' + score + ', best before ' + before + ', "new best!" ' + isNew);
    if (info[3] === 'true' && info[2] === '0' && overlays >= 1) { out.push(info); break; }
  }
}
if (host.errors.length) { console.log('FAIL: ' + host.errors.join('\n')); process.exit(1); }
if (!shots) lost.push('no shot was seen to end');
if (lost.length) { console.log('FAIL:\n  ' + lost.slice(0, 8).join('\n  ')); process.exit(1); }
if (bad.size) { console.log('FAIL: text the game would not show:\n  ' + [...bad].join('\n  ')); process.exit(1); }
console.log(out.length + ' games: bot damage ' + (out.reduce((a, r) => a + +r[0], 0) / Math.max(1, out.length)).toFixed(0) + ', level reached ' + (out.reduce((a, r) => a + +r[1], 0) / Math.max(1, out.length)).toFixed(1) + ', orange pegs hit ' + out.map(r => r[4] + '/16 of ' + r[5]).join(' '));
console.log('OK');

function aiming() {
  host.advance(0.1); host.layout();
  const [id, left, bottom, sc] = String(host.call('PRECT')).split(' ').map(Number);
  const move = (x, y) => { host.cursor = { x: left + x * sc, y: bottom + y * sc }; };
  const aim = () => { const [a, flying, balls] = String(host.call('PAIM')).split(' '); return { a: +a, flying: flying === 'true', balls: +balls }; };
  const want = (x, y) => +host.call('PWANT', x, y);
  const near = (a, b) => Math.abs(a - b) < 0.002;
  const say = (ok, what) => { if (!ok) lost.push('aiming: ' + what); };
  const down = () => host.script(id, 'OnMouseDown', 'LeftButton'), up = () => host.script(id, 'OnMouseUp', 'LeftButton');
  // a finger: there is no moving before the tap, the first tap is on the left, the second on the right
  host.run('PFRESH()'); say(+host.call('PMARKS') === 0, 'pegs without their dot or ring');
  host.run('PFRESH()'); move(100, 100); host.advance(0.1);
  move(600, 200); down(); up();
  let a = aim();
  say(a.flying && near(a.a, want(600, 200)), 'a tap at the right shot at ' + a.a + ' instead of ' + want(600, 200));
  // hold and drag: nothing is shot while the finger is down, the aim follows it, letting go shoots there
  host.run('PFRESH()'); move(100, 100); down(); host.advance(0.1);
  say(!aim().flying, 'shot before the finger was lifted');
  move(300, 100); host.advance(0.1);
  say(near(aim().a, want(300, 100)), 'the aim does not follow the finger');
  move(420, 90); up(); a = aim();
  say(a.flying && near(a.a, want(420, 90)), 'letting go shot at ' + a.a + ' instead of ' + want(420, 90));
  // let go outside the board: no shot
  host.run('PFRESH()'); move(300, 100); down(); move(-60, 100); up(); a = aim();
  say(!a.flying && a.balls === 10, 'a shot although it was let go outside the board');
  // held when the game is interrupted: no shot later
  move(300, 100); down(); host.run('__ADDON_NS.games.pegs.obj:OnPause()'); up();
  say(!aim().flying, 'a shot after an interruption');
  // the cursor rests on the board: the arrow keys aim; it moves: it aims again
  host.run('PFRESH()'); move(200, 200); host.advance(0.2);
  const before = aim().a;
  for (let i = 0; i < 10; i++) { host.key('RIGHT', true); host.key('RIGHT', false); host.advance(0.05); }
  say(near(aim().a, Math.min(-0.09, before + 0.6)), 'ten times Right with the mouse over the board: ' + before + ' -> ' + aim().a);
  move(210, 200); host.advance(0.05);
  say(near(aim().a, want(210, 200)), 'moving the mouse does not aim any more');
  // beside and above the launcher (which is at 350, 472)
  for (const [x, y, side] of [[100, 490, -3.05], [340, 498, -3.05], [100, 472, -3.05], [600, 490, -0.09], [360, 498, -0.09]]) {
    move(x, y); host.advance(0.05);
    say(near(aim().a, side), 'the cursor at ' + x + ', ' + y + ' aims at ' + aim().a + ' instead of ' + side);
  }
  host.run('local g = __ADDON_NS.games.pegs.obj; g.s = nil; g:showOverlay("start")');
  move(-500, -500);
}
