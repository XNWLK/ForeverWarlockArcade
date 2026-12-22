// Gets the web page's files ready to go online. Writes three generated files:
//   web/pack.js     everything that changes from version to version in one file: the page's own scripts, web/wow.lua, the
//                   .toc and the Lua files it lists, the small pictures. GitHub Pages compresses .js but not .lua, and one
//                   file can never be half old, half new. The Lua is kept as it is, so errors name the right file and line.
//   web/build.json  the fingerprint of each file the page loads (index.html reads it fresh on every visit). The big files
//                   that rarely change (web/fengari.js, web/icons.js) have their own, so a new version leaves them cached.
//   web/build.txt   one fingerprint of everything: which version is online
// Run before every commit that changes the page or the addon (check-all.js checks it).
//   node tools/stamp.js          writes them
//   node tools/stamp.js --check  only says whether they are up to date (exit 1 if not)
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..'), ADDON = 'WarlockArcade';
const MADE = ['web/build.txt', 'web/build.json', 'web/pack.js'];
const BIG = ['web/fengari.js', 'web/icons.js'], SCRIPTS = ['web/wow-core.js', 'web/wow-dom.js', 'web/sound.js'];
const read = f => fs.readFileSync(path.join(ROOT, f));
const text = f => read(f).toString('utf8').replace(/^\uFEFF/, '').replace(/\r/g, '');
const files = dir => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap(e => {
  const p = path.join(dir, e.name);
  return e.isDirectory() ? files(p) : [p];
});
// what index.html works out from the bytes it got (see "fits" there): the first 12 digits of the SHA-256
const print = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 12);

function pack() {
  const toc = ADDON + '/' + ADDON + '.toc';
  const lua = text(toc).split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#') && /\.lua$/i.test(l)).map(l => ADDON + '/' + l.replace(/\\/g, '/'));
  const out = ['// Made by tools/stamp.js from the files named in it. Do not edit.', 'window.ARCADE_PACK = { files: {'];
  [toc, 'web/wow.lua', ...lua].forEach(f => out.push(JSON.stringify(f) + ': ' + JSON.stringify(text(f)) + ','));
  out.push('}, media: {');
  // the rounded boxes and the shadow are drawn by the page itself (web/wow-dom.js, texUrl)
  fs.readdirSync(path.join(ROOT, 'web', 'media')).filter(f => /\.png$/.test(f) && !/^(rr\d|rl\d|shadow)/.test(f)).sort()
    .forEach(f => out.push(JSON.stringify(f.slice(0, -4)) + ': "data:image/png;base64,' + read('web/media/' + f).toString('base64') + '",'));
  out.push('} };');
  SCRIPTS.forEach(f => out.push('// ---- ' + f, text(f).trimEnd()));
  return out.join('\n') + '\n';
}
// the three files as they should be, by name
function make() {
  const list = files('web').map(f => f.replace(/\\/g, '/')).filter(f => !MADE.includes(f)).concat(files(ADDON).map(f => f.replace(/\\/g, '/'))).sort();
  const h = crypto.createHash('sha1');
  list.forEach(f => { h.update(f); h.update(read(f)); });
  const build = h.digest('hex').slice(0, 12), packed = pack(), prints = {};
  BIG.forEach(f => { prints[f] = print(text(f)); });
  prints['web/pack.js'] = print(packed);
  return { 'web/pack.js': packed, 'web/build.json': JSON.stringify({ build, files: prints }) + '\n', 'web/build.txt': build + '\n' };
}
module.exports = { make, print, BIG, SCRIPTS };

if (require.main === module) {
  const made = make(), build = made['web/build.txt'].trim();
  if (process.argv.includes('--check')) {
    const stale = Object.keys(made).filter(f => !fs.existsSync(path.join(ROOT, f)) || text(f) !== made[f]);
    if (stale.length) { console.log('FAIL: out of date: ' + stale.join(', ') + ' - run node tools/stamp.js'); process.exit(1); }
    console.log('OK: web/build.txt = ' + build + ', the pack is up to date');
  } else {
    Object.keys(made).forEach(f => fs.writeFileSync(path.join(ROOT, f), made[f]));
    console.log('web/build.txt = ' + build + ', web/pack.js: ' + Math.round(made['web/pack.js'].length / 1024) + ' KB');
  }
}
