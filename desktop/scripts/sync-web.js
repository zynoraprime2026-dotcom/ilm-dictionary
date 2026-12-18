// Keeps the desktop copy of the web app in step with the published one.
// The root index.html stays the source of truth for the browser build; the desktop shell
// needs its own copy because the packaging step only ships what sits beside main.js.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const dest = path.join(__dirname, '..', 'public');
fs.mkdirSync(dest, { recursive: true });
const files = ['index.html', 'manifest.webmanifest', 'sw.js', 'icon-192.png', 'icon-512.png'];
for (const f of files) {
  const from = path.join(root, f);
  if (!fs.existsSync(from)) { console.log('skip (missing):', f); continue; }
  fs.copyFileSync(from, path.join(dest, f));
  console.log('synced', f);
}
