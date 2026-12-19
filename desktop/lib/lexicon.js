// Lane's Lexicon, keyed by root.
//
// Lane is the classical English dictionary of Arabic: eight volumes, every meaning of a
// root with its authorities. The pack holds one entry per root (5,062 of them, 25 million
// characters) and is loaded on first use, because nobody reads all of Lane in one sitting.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const readline = require('readline');

const state = { ready: false, loading: null, entries: new Map(), bytes: 0 };

function packPath() { return process.env.LANE_PACK || path.join(path.dirname(process.env.POETRY_PACK || path.join(__dirname, '..', 'data', 'poems.jsonl.gz')), 'lane.jsonl.gz'); }

async function load() {
  if (state.ready) return state;
  if (state.loading) return state.loading;
  state.loading = (async () => {
    const file = packPath();
    if (!fs.existsSync(file)) { state.loading = null; return state; }
    const rl = readline.createInterface({ input: fs.createReadStream(file).pipe(zlib.createGunzip()), crlfDelay: Infinity });
    for await (const line of rl) {
      const i = line.indexOf('\t');
      if (i < 1) continue;
      state.entries.set(line.slice(0, i), line.slice(i + 1));
    }
    state.ready = true;
    state.loading = null;
    return state;
  })();
  return state.loading;
}

function entry(root) {
  return state.entries.get(root) || null;
}

function status() {
  const p = packPath();
  return {
    ready: state.ready, loading: Boolean(state.loading),
    entries: state.entries.size, packPath: p, packPresent: fs.existsSync(p),
    packMB: fs.existsSync(p) ? Math.round(fs.statSync(p).size / 1048576 * 10) / 10 : 0
  };
}

async function download(url) {
  const dest = packPath();
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const res = await fetch(url, { headers: { 'User-Agent': 'IlmDictionary/1.0' } });
  if (!res.ok) throw new Error('download failed: HTTP ' + res.status);
  const tmp = dest + '.part';
  const out = fs.createWriteStream(tmp);
  for await (const chunk of res.body) if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
  await new Promise((r) => out.end(r));
  fs.renameSync(tmp, dest);
  return fs.statSync(dest).size;
}

module.exports = { load, entry, status, download, packPath, state };
