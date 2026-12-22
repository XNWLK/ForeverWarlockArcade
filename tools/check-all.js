// Runs every check, side by side, the slowest first. The first that fails ends it: nothing new is started, what runs is
// stopped, and its whole output is shown. At the end one line per check, and again every line that starts with SKIPPED.
//   node tools/check-all.js [how many at a time=4]   (1 when the PC is busy with something else)
const { spawn } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
// check-daily starts four processes of its own: here its parts take their turns like every other check
const parts = /PARTS = \[([^\]]+)\]/.exec(fs.readFileSync(path.join(__dirname, 'check-daily.js'), 'utf8'));
const daily = parts ? parts[1].match(/\w+/g).map(p => ['check-daily.js', p]) : [['check-daily.js']];
const checks = [['stamp.js', '--check'], ['check-api.js'], ['check-data.js'], ['check-layout.js'], ['check-engine.js'], ['check-shard.js', '20'], ['check-juggler.js', '4'], ['check-higher.js', '20'], ['check-warlockle.js', '200'], ['check-ware.js', '6'], ['check-pegs.js', '4'], ['check-taptap.js'], ['check-merge.js', '10'], ['check-circles.js'], ['check-connections.js'], ['check-iconle.js'], ['check-typing.js'], ['check-gems.js', '3'], ['check-sweeper.js', '6'], ['check-flappy.js'], ['check-rotation.js', '600'], ['check-guessdps.js'], ['check-crack.js'], ...daily, ['check-spelllock.js'], ['check-ritual.js'], ['check-pairs.js'], ['check-snake.js'], ['check-runner.js'], ['check-stack.js'], ['check-push.js'], ['check-gate.js'], ['check-monkey.js', '400'], ['check-monkey.js', '200', '7', 'game'], ['check-lua51.js']];
// about how many seconds each takes (2026-12-22); only for the order, the rest is short
const SECONDS = {
  'check-monkey.js 400': 118, 'check-gate.js': 92, 'check-flappy.js': 54, 'check-gems.js 3': 49, 'check-engine.js': 45,
  'check-taptap.js': 38, 'check-shard.js 20': 38, 'check-snake.js': 31,
  'check-connections.js': 28, 'check-layout.js': 24, 'check-circles.js': 23, 'check-daily.js same2': 23,
  'check-rotation.js 600': 22, 'check-daily.js same1': 22, 'check-pegs.js 4': 22, 'check-sweeper.js 6': 20,
  'check-ware.js 6': 18, 'check-stack.js': 18, 'check-runner.js': 18, 'check-daily.js day': 18, 'check-juggler.js 4': 17,
  'check-crack.js': 17, 'check-spelllock.js': 14, 'check-guessdps.js': 10, 'check-higher.js 20': 9,
  'check-daily.js saves2': 9, 'check-daily.js saves3': 9,
};
const sec = c => SECONDS[c.join(' ')] || 0;
const queue = [...checks].sort((a, b) => sec(b) - sec(a)), running = new Set(), done = new Map();
const MANY = Math.max(1, Math.min(4, +process.argv[2] || 4));
let failed = null;
try { os.setPriority(os.constants.priority.PRIORITY_LOW); } catch (e) { /* the checks just run at normal priority */ }

const brief = out => out.trim().split('\n').slice(-2).join(' | ');
function next() {
  while (!failed && queue.length && running.size < MANY) start(queue.shift());
  if (!running.size) end();
}
function start(check) {
  const t0 = Date.now(), p = spawn(process.execPath, [path.join(__dirname, check[0]), ...check.slice(1)]);
  let out = '', over = false;
  running.add(p);
  p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
  const finish = code => {
    if (over) return;
    over = true; running.delete(p);
    const name = check.join(' '), took = Math.round((Date.now() - t0) / 1000);
    if (failed) { next(); return; }   // stopped because another one failed
    done.set(name, { out, took, code });
    if (code !== 0) {
      failed = name;
      running.forEach(q => q.kill());
    } else console.log(name + ' (' + took + ' s): ' + brief(out));
    next();
  };
  p.on('close', finish);
  p.on('error', e => { out += e.message; finish(1); });
}
function end() {
  console.log('\n---- summary ----');
  checks.forEach(c => { const n = c.join(' '), d = done.get(n); console.log((!d ? '-       ' : d.code ? 'FAILED  ' : 'ok      ') + n + (d ? ' (' + d.took + ' s)' : ' (not finished)')); });
  const skipped = [...done].flatMap(([n, d]) => d.out.split('\n').filter(l => /^\W*SKIPPED/.test(l)).map(l => n + ': ' + l.trim()));
  if (skipped.length) console.log('\n' + skipped.join('\n'));
  if (failed) { console.log('\n' + failed + ': FAILED\n' + done.get(failed).out); process.exit(1); }
  console.log(skipped.length ? 'ALL OK, but not everything was checked (see SKIPPED)' : 'ALL OK');
}
next();
