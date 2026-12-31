// The one thing the page may ask of the Windows and Linux app: let AI apps in, or keep them out.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('millflyDesktop', { assistant: (on) => ipcRenderer.invoke('assistant', !!on) });
