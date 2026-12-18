// Builds the Windows app folder without needing Wine: fetch the Electron runtime for
// win32, drop the app and its production dependencies beside it, rename the launcher.
// Run `npm run sync` first so public/ matches the published web app.
const fs = require('fs');
const path = require('path');
const https = require('https');
const { execSync } = require('child_process');
const os = require('os');

const ELECTRON_VERSION = process.env.ELECTRON_VERSION || '33.4.11';
const root = path.join(__dirname, '..');
const outDir = path.join(root, 'dist', 'Ilm Dictionary');
const zipPath = path.join(os.tmpdir(), 'electron-win32.zip');

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(dest);
    const get = (u) => https.get(u, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) return get(res.headers.location);
      if (res.statusCode !== 200) return reject(new Error('download failed ' + res.statusCode));
      res.pipe(file);
      file.on('finish', () => file.close(() => resolve()));
    }).on('error', reject);
    get(url);
  });
}

(async () => {
  fs.rmSync(path.join(root, 'dist'), { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  console.log('fetching Electron', ELECTRON_VERSION, 'for win32-x64');
  await download('https://github.com/electron/electron/releases/download/v' + ELECTRON_VERSION + '/electron-v' + ELECTRON_VERSION + '-win32-x64.zip', zipPath);
  execSync('python3 -c "import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])" "' + zipPath + '" "' + outDir + '"', { stdio: 'inherit' });
  fs.renameSync(path.join(outDir, 'electron.exe'), path.join(outDir, 'Ilm Dictionary.exe'));
  for (const f of ['main.js', 'server.js', 'package.json']) fs.copyFileSync(path.join(root, f), path.join(outDir, f));
  fs.cpSync(path.join(root, 'public'), path.join(outDir, 'public'), { recursive: true });
  const appDir = path.join(outDir, 'resources', 'app');
  fs.mkdirSync(appDir, { recursive: true });
  for (const f of ['main.js', 'server.js', 'package.json']) fs.copyFileSync(path.join(root, f), path.join(appDir, f));
  fs.cpSync(path.join(root, 'public'), path.join(appDir, 'public'), { recursive: true });
  fs.cpSync(path.join(root, 'node_modules'), path.join(appDir, 'node_modules'), { recursive: true, filter: (s) => !s.includes('electron') });
  console.log('built:', outDir);
})();
