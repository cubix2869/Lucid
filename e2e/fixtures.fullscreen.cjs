// A stand-in for a PDF reader: a plain full-screen app on its own Space.
const { app, BrowserWindow } = require('electron');
app.setName('Reader');
app.whenReady().then(() => {
  const window = new BrowserWindow({ width: 900, height: 700, title: 'Reader', fullscreen: process.argv.includes('--full') });
  window.loadURL('data:text/html,<title>Reader</title><textarea autofocus style="width:100%;height:80vh;font-size:20px">');
});
