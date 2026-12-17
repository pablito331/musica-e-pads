const { app, BrowserWindow, ipcMain, protocol, net, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

// Serve o núcleo HTML5 (www/) por app:// para fetch/IndexedDB funcionarem
// igual ao Android (seed, áudios .opus, importação).
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

function wwwDir() {
  // empacotado: resources/www ; desenvolvimento: ../www
  const packaged = path.join(process.resourcesPath || '', 'www');
  if (app.isPackaged && fs.existsSync(packaged)) return packaged;
  return path.join(__dirname, '..', 'www');
}

app.whenReady().then(() => {
  protocol.handle('app', (request) => {
    const url = new URL(request.url);
    let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    if (!rel) rel = 'index.html';
    const file = path.join(wwwDir(), rel);
    if (!file.startsWith(wwwDir())) return new Response('forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });

  // Ponte do Drive público: requisições pelo processo principal, sem CORS.
  ipcMain.handle('drive:fetchText', async (_e, url) => {
    const r = await net.fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.text();
  });
  ipcMain.handle('drive:fetchBase64', async (_e, url) => {
    const r = await net.fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
    return buf.toString('base64');
  });

  const win = new BrowserWindow({
    width: 1100,
    height: 800,
    title: 'Músicas e Pads',
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.removeMenu();
  win.loadURL('app://local/index.html');
  if (process.env.MP_SMOKE_TEST) {
    win.webContents.once('did-finish-load', async () => {
      try {
        const info = await win.webContents.executeJavaScript(
          `new Promise(res=>setTimeout(()=>res({title:document.title,text:document.body.innerText.slice(0,300),songs:(window.SEED_DATA&&SEED_DATA.songs||[]).length}),2500))`
        );
        console.log('SMOKE_OK', JSON.stringify(info));
      } catch (e) { console.log('SMOKE_FAIL', e.message); }
      app.quit();
    });
  }
});

app.on('window-all-closed', () => app.quit());
