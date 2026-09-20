const { app, BrowserWindow, Menu, Tray, nativeImage, shell } = require('electron')
const path = require('node:path')

app.setName('BagSwap')

let mainWindow = null
let tray = null

function iconPath() {
  return path.join(__dirname, '..', 'build', 'icon.png')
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

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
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

app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  createWindow()
  createTray()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
