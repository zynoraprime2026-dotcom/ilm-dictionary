// Poetry index for the desktop app.
//
// Two files make up the pack: poems (one per line) and a token -> root table built from
// arramooz. Search answers both ways: the word as written, and every other form of its
// root, so صبر reaches صَبَرَ, صابر and الصبر alike. The index is built on first search
// (75k poems, about five seconds) and kept in memory.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const readline = require('readline');

const HARAKAT = /[\u064B-\u0652\u0670\u0640]/g;
const WORD = /[\u0600-\u06FF\u0750-\u077F]+/g;
const ARTICLE = /^(وال|بال|كال|فال|ال|لل)/;

function norm(t) {
  return String(t)
    .replace(HARAKAT, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^\u0600-\u06FF\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const state = {
  ready: false, loading: null, poems: [], index: new Map(),
  roots: new Map(), rootTokens: new Map(), builtMs: 0, error: null, rootCoverage: 0
};

function packPath() { return process.env.POETRY_PACK || path.join(__dirname, '..', 'data', 'poems.jsonl.gz'); }
function rootsPath() { return process.env.POETRY_ROOTS || path.join(path.dirname(packPath()), 'roots.jsonl.gz'); }

async function readLines(file, onLine) {
  const rl = readline.createInterface({ input: fs.createReadStream(file).pipe(zlib.createGunzip()), crlfDelay: Infinity });
  for await (const line of rl) if (line) onLine(line);
}

async function load() {
  if (state.ready) return state;
  if (state.loading) return state.loading;
  state.loading = (async () => {
    if (!fs.existsSync(packPath())) {
      state.error = 'pack not downloaded';
      state.loading = null;
      return state;
    }
    // A pack from an earlier version has the poems but no root table. Fetch the missing
    // piece quietly instead of leaving root search silently off.
    if (!fs.existsSync(rootsPath())) {
      const url = process.env.POETRY_ROOTS_URL || 'https://github.com/zynoraprime2026-dotcom/ilm-dictionary/releases/download/poetry-pack-v2/roots.jsonl.gz';
      try { await fetchTo(url, rootsPath()); } catch (e) { /* word search still works */ }
    }
    const t0 = Date.now();
    const poems = [];
    const index = new Map();
    const push = (key, id) => {
      const arr = index.get(key);
      if (arr) { if (arr[arr.length - 1] !== id) arr.push(id); } else index.set(key, [id]);
    };

    await readLines(packPath(), (line) => {
      const [text, poet, era, meter, theme, title, url] = line.split('\t');
      const id = poems.length;
      poems.push({ text: text || '', poet: poet || '', era: era || '', meter: meter || '', theme: theme || '', title: title || '', url: url || '' });
      const seen = new Set();
      for (const w of (text || '').match(WORD) || []) {
        const n = norm(w);
        if (n.length < 2 || seen.has(n)) continue;
        seen.add(n);
        push(n, id);
        // Also index the bare form, so a search for صبر finds الصبر.
        const bare = n.replace(ARTICLE, '');
        if (bare !== n && bare.length >= 2 && !seen.has(bare)) { seen.add(bare); push(bare, id); }
      }
    });

    // token -> root, then inverted so a root can list its forms
    if (fs.existsSync(rootsPath())) {
      await readLines(rootsPath(), (line) => {
        const [tok, root] = line.split('\t');
        if (!tok || !root) return;
        state.roots.set(tok, root);
        const arr = state.rootTokens.get(root);
        if (arr) arr.push(tok); else state.rootTokens.set(root, [tok]);
      });
    }

    state.poems = poems;
    state.index = index;
    state.ready = true;
    state.builtMs = Date.now() - t0;
    state.error = null;
    state.loading = null;
    return state;
  })();
  return state.loading;
}

// The match can be the exact word, the same word without its article, or any other form
// of the same root. Whichever it is, show the line where it happens.
function snippet(text, qnorm, root) {
  WORD.lastIndex = 0;
  let m;
  while ((m = WORD.exec(text))) {
    const n = norm(m[0]);
    const hit = n === qnorm || n.replace(ARTICLE, '') === qnorm || (root && state.roots.get(n) === root);
    if (hit) {
      const s = Math.max(0, m.index - 70);
      const e = Math.min(text.length, m.index + m[0].length + 110);
      return (s > 0 ? '…' : '') + text.slice(s, e).replace(/\s+/g, ' ').trim() + (e < text.length ? '…' : '');
    }
  }
  return text.slice(0, 170).replace(/\s+/g, ' ').trim() + (text.length > 170 ? '…' : '');
}

// Root for whatever the user typed: a known form resolves through the table, and a bare
// three-letter query is treated as a root itself.
function rootOf(q) {
  if (state.roots.has(q)) return state.roots.get(q);
  const bare = q.replace(ARTICLE, '');
  if (state.roots.has(bare)) return state.roots.get(bare);
  if (q.length === 3 && state.rootTokens.has(q)) return q;
  return null;
}

function search(query, opts) {
  const q = norm(query);
  const limit = Math.min(Math.max(Number(opts && opts.limit) || 20, 1), 60);
  if (!q) return { query, total: 0, byWord: 0, byRoot: 0, results: [], ready: state.ready };

  const wordIds = new Set(state.index.get(q) || []);
  const root = rootOf(q);
  const rootIds = new Set();
  if (root) {
    for (const tok of state.rootTokens.get(root) || []) {
      for (const id of state.index.get(tok) || []) rootIds.add(id);
    }
  }
  const all = [...wordIds, ...[...rootIds].filter((id) => !wordIds.has(id))];

  const results = all.slice(0, limit).map((id) => {
    const p = state.poems[id];
    return {
      poet: p.poet, era: p.era, meter: p.meter, theme: p.theme, title: p.title, url: p.url,
      snippet: snippet(p.text, q, root), byRoot: !wordIds.has(id)
    };
  });
  const eras = {};
  for (const id of all) { const e = state.poems[id].era || '?'; eras[e] = (eras[e] || 0) + 1; }
  return {
    query, normalized: q, root,
    total: all.length, byWord: wordIds.size, byRoot: rootIds.size,
    results, eras, ready: state.ready
  };
}

function status() {
  const p = packPath();
  return {
    ready: state.ready, loading: Boolean(state.loading),
    poems: state.poems.length, tokens: state.index.size,
    roots: state.rootTokens.size, rootTokens: state.roots.size,
    builtMs: state.builtMs, packPath: p, packPresent: fs.existsSync(p),
    packMB: fs.existsSync(p) ? Math.round(fs.statSync(p).size / 1048576 * 10) / 10 : 0,
    rootsPresent: fs.existsSync(rootsPath()), error: state.error
  };
}

async function fetchTo(url, dest) {
  const res = await fetch(url, { headers: { 'User-Agent': 'IlmDictionary/1.0' } });
  if (!res.ok) throw new Error('download failed: HTTP ' + res.status + ' for ' + url.split('/').pop());
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = dest + '.part';
  const out = fs.createWriteStream(tmp);
  for await (const chunk of res.body) {
    if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
  }
  await new Promise((r) => out.end(r));
  fs.renameSync(tmp, dest);
  return fs.statSync(dest).size;
}

async function download(poemsUrl, rootsUrl) {
  const a = await fetchTo(poemsUrl, packPath());
  const b = rootsUrl ? await fetchTo(rootsUrl, rootsPath()) : 0;
  return { poems: a, roots: b };
}

module.exports = { load, search, status, download, norm, packPath, rootsPath, state };
