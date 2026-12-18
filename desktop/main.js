// Desktop shell: one window, one local server, no remote page loading.
const { app, BrowserWindow, Menu, shell } = require('electron');
// The poetry pack is a one-time download that belongs to the user, not to the install
// folder, so it survives updates: keep it in the app's user data directory.
process.env.POETRY_PACK = require('path').join(app.getPath('userData'), 'poems.jsonl.gz');
const path = require('path');
const { start } = require('./server');

let win = null;
let localPort = 7373;

async function boot() {
  try {
    const out = await start(localPort);
    localPort = out.port;
  } catch (e) {
    console.error('local server failed:', e.message);
  }
  win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 900,
    minHeight: 620,
    backgroundColor: '#0E2A2B',
    title: 'Ilm Dictionary',
    icon: path.join(__dirname, 'public', 'icon-512.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, spellcheck: false }
  });
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'File', submenu: [{ role: 'reload' }, { role: 'quit' }] },
    { label: 'Edit', submenu: [{ role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { role: 'toggleDevTools' }] },
    { label: 'Help', submenu: [{ label: 'Ilm API status', click: () => shell.openExternal('https://ilm-api.vercel.app/v1/health') }] }
  ]));
  win.loadURL('http://127.0.0.1:' + localPort + '/');
  win.on('closed', () => { win = null; });
}

app.whenReady().then(boot);
app.on('window-all-closed', () => app.quit());
app.on('activate', () => { if (!win) boot(); });
