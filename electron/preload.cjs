const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('bagswapDesktop', {
  isDesktop: true,
  platform: process.platform,
  protocol: 'bagswap',
  onProtocolUrl: (callback) => {
    const listener = (_event, url) => callback(url)
    ipcRenderer.on('protocol-url', listener)
    return () => ipcRenderer.removeListener('protocol-url', listener)
  },
  switchApiFetch: (path, init = {}) => ipcRenderer.invoke('switch-api', { path, ...init })
})
