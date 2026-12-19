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

  // ---- poetry ----
  // The pack is a one-time download; the index is built on first search and kept in memory.
  const poetry = require('./lib/poetry');
  const PACK_URL = process.env.POETRY_PACK_URL || 'https://github.com/zynoraprime2026-dotcom/ilm-dictionary/releases/download/poetry-pack-v2/poems.jsonl.gz';
  const ROOTS_URL = process.env.POETRY_ROOTS_URL || 'https://github.com/zynoraprime2026-dotcom/ilm-dictionary/releases/download/poetry-pack-v2/roots.jsonl.gz';

  app.get('/poetry/status', (req, res) => res.json({ ...poetry.status(), downloadUrl: PACK_URL, rootsUrl: ROOTS_URL }));

  app.post('/poetry/download', async (req, res) => {
    try {
      const out = await poetry.download(PACK_URL, ROOTS_URL);
      await poetry.load();
      res.json({ ok: true, ...poetry.status(), bytes: out.bytes });
    } catch (e) {
      res.status(502).json({ error: String(e.message || e) });
    }
  });

  app.get('/poetry/search', async (req, res) => {
    try {
      await poetry.load();
      const st = poetry.status();
      if (!st.ready) return res.status(409).json({ error: 'poetry pack not downloaded', status: st, downloadUrl: PACK_URL });
      res.json(poetry.search(String(req.query.q || ''), { limit: req.query.limit }));
    } catch (e) {
      res.status(500).json({ error: String(e.message || e) });
    }
  });

  // ---- Lane's Lexicon ----
  const lexicon = require('./lib/lexicon');
  const LANE_URL = process.env.LANE_PACK_URL || 'https://github.com/zynoraprime2026-dotcom/ilm-dictionary/releases/download/lane-pack-v1/lane.jsonl.gz';

  app.get('/dict/status', (req, res) => res.json({ ...lexicon.status(), downloadUrl: LANE_URL }));

  app.post('/dict/download', async (req, res) => {
    try {
      const bytes = await lexicon.download(LANE_URL);
      await lexicon.load();
      res.json({ ok: true, ...lexicon.status(), bytes });
    } catch (e) { res.status(502).json({ error: String(e.message || e) }); }
  });

  // A word resolves to its root through the poetry table, so the same input works
  // whether the owner types كَتَبَ, الكتاب or the bare root.
  app.get('/dict/root', async (req, res) => {
    try {
      const poetry = require('./lib/poetry');
      await poetry.load();
      await lexicon.load();
      const q = poetry.norm(String(req.query.root || req.query.q || ''));
      if (!q) return res.status(400).json({ error: 'give a root or a word' });
      let root = q;
      if (!lexicon.state.entries.has(q)) {
        const viaPoetry = poetry.state.roots.get(q) || poetry.state.roots.get(q.replace(/^(وال|بال|كال|فال|ال|لل)/, ''));
        if (viaPoetry && lexicon.state.entries.has(viaPoetry)) root = viaPoetry;
        else if (q.length === 3 && lexicon.state.entries.has(q)) root = q;
        else return res.status(404).json({ error: 'Lane has no entry for ' + q, tried: root });
      }
      const text = lexicon.entry(root);
      res.json({ query: q, root, chars: text ? text.length : 0, entry: text, ready: lexicon.state.ready });
    } catch (e) { res.status(500).json({ error: String(e.message || e) }); }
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
