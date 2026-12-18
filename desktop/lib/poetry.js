// Poetry index for the desktop app.
//
// The pack is one gzipped line per poem (text, poet, era, meter, theme, title, url),
// built from the Ashaar corpus and limited to the classical eras. It is loaded on first
// search and indexed in memory: 75k poems takes about five seconds and answers a word in
// under a millisecond, which is the right trade for a study tool that is used all day.
const fs = require('fs');
const zlib = require('zlib');
const readline = require('readline');

const HARAKAT = /[\u064B-\u0652\u0670\u0640]/g;
const WORD = /[\u0600-\u06FF\u0750-\u077F]+/g;

// Diacritics, hamza seats and ta marbuta are dropped so a search for كتب finds كَتَبَ,
// and a search for صلاة finds صَلَاة and صلوة alike.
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

const state = { ready: false, loading: null, poems: [], index: new Map(), packPath: '', builtMs: 0, error: null };

function packPath() {
  return process.env.POETRY_PACK || require('path').join(__dirname, '..', 'data', 'poems.jsonl.gz');
}

async function load() {
  if (state.ready) return state;
  if (state.loading) return state.loading;
  state.loading = (async () => {
    const file = packPath();
    state.packPath = file;
    if (!fs.existsSync(file)) {
      state.error = 'pack not downloaded';
      state.loading = null;
      return state;
    }
    const t0 = Date.now();
    const poems = [];
    const index = new Map();
    const rl = readline.createInterface({ input: fs.createReadStream(file).pipe(zlib.createGunzip()), crlfDelay: Infinity });
    for await (const line of rl) {
      if (!line) continue;
      const [text, poet, era, meter, theme, title, url] = line.split('\t');
      const id = poems.length;
      poems.push({ text: text || '', poet: poet || '', era: era || '', meter: meter || '', theme: theme || '', title: title || '', url: url || '' });
      const seen = new Set();
      const words = (text || '').match(WORD) || [];
      for (const w of words) {
        const n = norm(w);
        if (n.length < 2 || seen.has(n)) continue;
        seen.add(n);
        const arr = index.get(n);
        if (arr) arr.push(id); else index.set(n, [id]);
      }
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

// The poem text keeps its diacritics, so the snippet has to be cut from the original
// string while matching on the normalised form of each word.
function snippet(text, qnorm) {
  WORD.lastIndex = 0;
  let m;
  while ((m = WORD.exec(text))) {
    if (norm(m[0]) === qnorm) {
      const s = Math.max(0, m.index - 70);
      const e = Math.min(text.length, m.index + m[0].length + 110);
      return (s > 0 ? '…' : '') + text.slice(s, e).replace(/\s+/g, ' ').trim() + (e < text.length ? '…' : '');
    }
  }
  return text.slice(0, 170).replace(/\s+/g, ' ').trim() + (text.length > 170 ? '…' : '');
}

function search(query, opts) {
  const q = norm(query);
  const limit = Math.min(Math.max(Number(opts && opts.limit) || 20, 1), 60);
  if (!q) return { query, total: 0, results: [], ready: state.ready };
  const ids = state.index.get(q) || [];
  const results = [];
  for (const id of ids.slice(0, limit)) {
    const p = state.poems[id];
    results.push({ poet: p.poet, era: p.era, meter: p.meter, theme: p.theme, title: p.title, url: p.url, snippet: snippet(p.text, q) });
  }
  const eras = {};
  for (const id of ids) { const e = state.poems[id].era || '?'; eras[e] = (eras[e] || 0) + 1; }
  return { query, normalized: q, total: ids.length, results, eras, ready: state.ready };
}

function status() {
  return {
    ready: state.ready,
    loading: Boolean(state.loading),
    poems: state.poems.length,
    tokens: state.index.size,
    builtMs: state.builtMs,
    packPath: state.packPath || packPath(),
    packPresent: fs.existsSync(packPath()),
    packMB: fs.existsSync(packPath()) ? Math.round(fs.statSync(packPath()).size / 1048576 * 10) / 10 : 0,
    error: state.error
  };
}

async function download(url, onProgress) {
  const dest = packPath();
  fs.mkdirSync(require('path').dirname(dest), { recursive: true });
  const res = await fetch(url, { headers: { 'User-Agent': 'IlmDictionary/1.0' } });
  if (!res.ok) throw new Error('download failed: HTTP ' + res.status);
  const total = Number(res.headers.get('content-length')) || 0;
  let got = 0;
  const tmp = dest + '.part';
  const out = fs.createWriteStream(tmp);
  for await (const chunk of res.body) {
    got += chunk.length;
    if (onProgress) onProgress(total ? Math.round(got / total * 100) : null, got, total);
    if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
  }
  await new Promise((r) => out.end(r));
  fs.renameSync(tmp, dest);
  return { bytes: got };
}

module.exports = { load, search, status, download, norm, packPath, state };
