const { contextBridge } = require('electron')

contextBridge.exposeInMainWorld('bagswapDesktop', {
  isDesktop: true,
  platform: process.platform
})
