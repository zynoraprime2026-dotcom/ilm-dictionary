// Classical dictionaries, keyed by root.
//
// Two packs, one shape: root then article. Lane gives the English treatment of every
// meaning; Lisan al-Arab gives the Arabic one, in Ibn Manzur's own words. Both are loaded
// on first use, because nobody reads eight volumes at startup.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const readline = require('readline');

const DICTS = {
  lane: { label: "Lane's Lexicon", lang: 'en' },
  lisan: { label: 'Lisan al-Arab', lang: 'ar' }
};

const state = { loaded: {}, loading: {}, entries: { lane: new Map(), lisan: new Map() } };

function dataDir() {
  const poems = process.env.POETRY_PACK || path.join(__dirname, '..', 'data', 'poems.jsonl.gz');
  return path.dirname(poems);
}

function packPath(dict) {
  const env = dict === 'lane' ? process.env.LANE_PACK : process.env.LISAN_PACK;
  return env || path.join(dataDir(), dict + '.jsonl.gz');
}

async function load(dict) {
  if (state.loaded[dict]) return state;
  if (state.loading[dict]) return state.loading[dict];
  state.loading[dict] = (async () => {
    const file = packPath(dict);
    if (!fs.existsSync(file)) { state.loading[dict] = null; return state; }
    const rl = readline.createInterface({ input: fs.createReadStream(file).pipe(zlib.createGunzip()), crlfDelay: Infinity });
    for await (const line of rl) {
      const i = line.indexOf('\t');
      if (i < 1) continue;
      state.entries[dict].set(line.slice(0, i), line.slice(i + 1));
    }
    state.loaded[dict] = true;
    state.loading[dict] = null;
    return state;
  })();
  return state.loading[dict];
}

async function loadAll() { await load('lane'); await load('lisan'); return state; }

function entry(dict, root) { return state.entries[dict].get(root) || null; }

function status() {
  const out = { dictionaries: {} };
  for (const [dict, meta] of Object.entries(DICTS)) {
    const p = packPath(dict);
    out.dictionaries[dict] = {
      ...meta, ready: Boolean(state.loaded[dict]), entries: state.entries[dict].size,
      packPath: p, packPresent: fs.existsSync(p),
      packMB: fs.existsSync(p) ? Math.round(fs.statSync(p).size / 1048576 * 10) / 10 : 0
    };
  }
  // Kept for the older UI: Lane's numbers at the top level.
  const lane = out.dictionaries.lane;
  return { ...out, ready: lane.ready, entries: lane.entries, packPath: lane.packPath, packPresent: lane.packPresent, packMB: lane.packMB };
}

async function fetchTo(url, dest) {
  const res = await fetch(url, { headers: { 'User-Agent': 'IlmDictionary/1.0' } });
  if (!res.ok) throw new Error('download failed: HTTP ' + res.status + ' for ' + url.split('/').pop());
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = dest + '.part';
  const out = fs.createWriteStream(tmp);
  for await (const chunk of res.body) if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
  await new Promise((r) => out.end(r));
  fs.renameSync(tmp, dest);
  return fs.statSync(dest).size;
}

async function download(urls) {
  const sizes = {};
  for (const [dict, url] of Object.entries(urls || {})) {
    if (!url) continue;
    if (fs.existsSync(packPath(dict))) { sizes[dict] = 0; continue; }
    sizes[dict] = await fetchTo(url, packPath(dict));
  }
  await loadAll();
  return sizes;
}

module.exports = { load, loadAll, entry, status, download, packPath, state, DICTS };
