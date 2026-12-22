// A tiny static web server for trying the page locally (GitHub Pages serves the same files).
// On localhost the page reads the single files; http://localhost:8775/?pack=1 runs the packed way of the live page, with a
// pack made on the spot (what tools/stamp.js would write now).
//   node tools/serve.js [port=8775]
const http = require('http'), fs = require('fs'), path = require('path');
const stamp = require('./stamp.js');
const ROOT = path.join(__dirname, '..');
const PORT = +process.argv[2] || +process.env.PORT || 8775;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.lua': 'text/plain; charset=utf-8', '.toc': 'text/plain; charset=utf-8', '.json': 'application/json', '.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json' };
http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p.endsWith('/')) p += 'index.html';
  if (p === '/web/pack.js' || p === '/web/build.json') {
    let made;
    try { made = stamp.make()[p.slice(1)]; } catch (e) { console.log(e.message); res.writeHead(500); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)], 'Cache-Control': 'no-store' });
    return res.end(made);
  }
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT) || /[\\/](private|tools|\.git)([\\/]|$)/.test(path.relative(ROOT, file).replace(/^/, '/'))) { res.writeHead(404); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
}).listen(PORT, () => console.log('Forever Warlock Arcade on http://localhost:' + PORT));
