const { app, BrowserWindow, Menu, Tray, nativeImage, shell, ipcMain } = require('electron')
const path = require('node:path')

app.setName('BagSwap')

const PROTOCOL = 'bagswap'

let mainWindow = null
let tray = null

function iconPath() {
  return path.join(__dirname, '..', 'build', 'icon.png')
}

function isExternalWalletUrl(url) {
  if (!url) return false
  return /^(wc:|bagswap:|https?:|metamask:|trust:|rainbow:|cbwallet:|imtoken:|coin98:)/i.test(url)
}

function protocolUrlFromArgv(argv) {
  return (argv || []).find((arg) => typeof arg === 'string' && (arg.startsWith(`${PROTOCOL}:`) || arg.startsWith('wc:')))
}

function sendProtocolUrl(url) {
  if (!url || !mainWindow) return
  mainWindow.webContents.send('protocol-url', url)
}

function createWindow() {
  const icon = nativeImage.createFromPath(iconPath())

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 880,
    minHeight: 640,
    title: 'BagSwap',
    backgroundColor: '#0F0B08',
    autoHideMenuBar: true,
    icon,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  const devUrl = process.env.VITE_DEV_SERVER_URL
  if (devUrl) {
    mainWindow.loadURL(devUrl)
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
  }

  // WalletConnect QR modal / wallet apps open wc: and https links in a new window.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalWalletUrl(url)) {
      shell.openExternal(url)
    }
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('file:') || url.startsWith('http://127.0.0.1') || url.startsWith('http://localhost')) return
    event.preventDefault()
    if (url.startsWith(`${PROTOCOL}:`) || url.startsWith('wc:')) {
      sendProtocolUrl(url)
      return
    }
    if (isExternalWalletUrl(url)) shell.openExternal(url)
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

function createTray() {
  const icon = nativeImage.createFromPath(iconPath())
  if (icon.isEmpty()) return
  tray = new Tray(icon.resize({ width: 18, height: 18 }))
  tray.setToolTip('BagSwap')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: 'Open BagSwap',
        click: () => {
          if (mainWindow) {
            mainWindow.show()
            mainWindow.focus()
          } else {
            createWindow()
          }
        }
      },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() }
    ])
  )
}

function registerProtocolClient() {
  if (process.defaultApp) {
    if (process.argv.length >= 2) {
      app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1])])
    }
  } else {
    app.setAsDefaultProtocolClient(PROTOCOL)
  }
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv) => {
    const url = protocolUrlFromArgv(argv)
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
      if (url) sendProtocolUrl(url)
    }
  })

  app.on('open-url', (event, url) => {
    event.preventDefault()
    if (mainWindow) sendProtocolUrl(url)
    else app.once('ready', () => sendProtocolUrl(url))
  })

  app.whenReady().then(() => {
    registerProtocolClient()
    Menu.setApplicationMenu(null)
    createWindow()
    createTray()

    const launchUrl = protocolUrlFromArgv(process.argv)
    if (launchUrl) {
      mainWindow.webContents.once('did-finish-load', () => sendProtocolUrl(launchUrl))
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
}

ipcMain.handle('desktop-info', () => ({
  isDesktop: true,
  platform: process.platform,
  protocol: PROTOCOL
}))

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
