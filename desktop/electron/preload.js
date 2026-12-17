const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('DesktopDrive', {
  fetchText: (url) => ipcRenderer.invoke('drive:fetchText', url),
  fetchBase64: (url) => ipcRenderer.invoke('drive:fetchBase64', url),
});
