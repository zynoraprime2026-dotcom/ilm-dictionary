// Local server for the desktop build.
//
// It serves the app itself and proxies the Ilm API, so the app talks to one origin and
// works the same whether it runs in a browser or inside the desktop window. Later this
// same server is where the offline dictionary and poetry index will be served from.
const express = require('express');
const path = require('path');
const http = require('http');
const https = require('https');

const REMOTE = process.env.ILM_REMOTE || 'https://ilm-api.vercel.app';

function createServer() {
  const app = express();
  app.disable('x-powered-by');

  // Proxy first: /web/* is the API surface the app already uses.
  app.use('/web', (req, res) => {
    const target = new URL(REMOTE + '/web' + req.url);
    const lib = target.protocol === 'https:' ? https : http;
    const upstream = lib.request(target, {
      method: req.method,
      headers: { ...req.headers, host: target.host, 'accept-encoding': 'identity' }
    }, (up) => {
      res.statusCode = up.statusCode || 502;
      for (const [k, v] of Object.entries(up.headers)) {
        if (k === 'transfer-encoding' || k === 'content-encoding') continue;
        res.setHeader(k, v);
      }
      up.pipe(res);
    });
    upstream.on('error', (e) => {
      res.statusCode = 502;
      res.json({ error: 'upstream unavailable: ' + e.message });
    });
    if (req.method === 'GET' || req.method === 'HEAD') upstream.end();
    else req.pipe(upstream);
  });

  app.use(express.static(path.join(__dirname, 'public'), { etag: true, maxAge: 0 }));
  app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
  return app;
}

function start(port) {
  const app = createServer();
  return new Promise((resolve, reject) => {
    const srv = app.listen(port, '127.0.0.1', () => resolve({ server: srv, port: srv.address().port }));
    srv.on('error', reject);
  });
}

module.exports = { createServer, start };

if (require.main === module) {
  start(Number(process.env.PORT) || 7373).then(({ port }) => {
    console.log('Ilm Dictionary running at http://127.0.0.1:' + port);
  }).catch((e) => { console.error(e); process.exit(1); });
}
