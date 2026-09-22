const { app, BrowserWindow, Menu, Tray, nativeImage, shell, ipcMain } = require('electron')
const path = require('node:path')

app.setName('BagSwap')

const PROTOCOL = 'bagswap'
const SWITCH_API = 'https://quote.switch.win'

let mainWindow = null
let tray = null

function iconPath() {
  return path.join(__dirname, '..', 'build', 'icon.png')
}

function isAllowedExternal(url) {
  if (!url) return false
  if (url.startsWith('wc:') || url.startsWith(`${PROTOCOL}:`)) return true
  try {
    const parsed = new URL(url)
    if (parsed.protocol === 'https:') return true
    if (parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')) return true
    return false
  } catch {
    return false
  }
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
    backgroundColor: '#0B1220',
    autoHideMenuBar: true,
    icon,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false
    }
  })

  const devUrl = process.env.VITE_DEV_SERVER_URL
  if (devUrl) {
    const base = devUrl.replace(/\/$/, '')
    mainWindow.loadURL(`${base}/swap`)
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { hash: '/swap' })
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedExternal(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('file:') || url.startsWith('http://127.0.0.1') || url.startsWith('http://localhost')) return
    event.preventDefault()
    if (url.startsWith(`${PROTOCOL}:`) || url.startsWith('wc:')) {
      sendProtocolUrl(url)
      return
    }
    if (isAllowedExternal(url)) shell.openExternal(url)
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

ipcMain.handle('switch-api', async (_event, payload) => {
  const pathName = typeof payload?.path === 'string' ? payload.path : ''
  if (!pathName.startsWith('/') || pathName.includes('://') || pathName.includes('..')) {
    return { ok: false, status: 400, text: 'Invalid Switch API path' }
  }
  const url = `${SWITCH_API}${pathName}`
  const res = await fetch(url, {
    method: payload.method || 'GET',
    headers: {
      accept: 'application/json',
      ...(payload.body ? { 'content-type': 'application/json' } : {})
    },
    body: payload.body
  })
  return { ok: res.ok, status: res.status, text: await res.text() }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
