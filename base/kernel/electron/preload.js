const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('ar', {
  getStatus: () => ipcRenderer.invoke('get-status'),
  runEngine: (engine, task) => ipcRenderer.invoke('run-engine', engine, task)
});
