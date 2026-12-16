// desktop/preload.cjs — 最小桥：只暴露版本与配置读取（contextIsolation）
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('arDesktop', {
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
  getConfig: () => ipcRenderer.invoke('app:getConfig'),
  setBaseUrl: (url) => ipcRenderer.invoke('app:setBaseUrl', url),
})
