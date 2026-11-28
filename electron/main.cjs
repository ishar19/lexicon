/**
 * Lexicon — Electron main process.
 *
 * Runs the reader as a real Mac application: native window chrome, a full menu
 * bar wired to the app's own commands, Finder integration (Open With, recent
 * documents, reveal in Finder, native save dialogs) and documents that are read
 * from wherever they live on disk instead of being copied into a hidden store.
 */
const { app, BrowserWindow, Menu, dialog, shell, ipcMain, nativeTheme } = require('electron')
const path = require('node:path')
const fs = require('node:fs/promises')
const fsSync = require('node:fs')
const { buildMenu } = require('./menu.cjs')

/**
 * The window is loaded from file://, and stays there: the library lives in
 * IndexedDB, which is keyed by origin, so changing how the bundle is served
 * would hide every document, highlight and note the reader already has.
 */
const INDEX_HTML = path.join(__dirname, '..', 'dist', 'index.html')

const isMac = process.platform === 'darwin'
/** dev mode is explicit, so `electron .` after a build runs the real bundle */
const isDev = !app.isPackaged && !!process.env.LEXICON_DEV
const DEV_URL = process.env.LEXICON_DEV_URL || 'http://localhost:5180'

/** documents asked for before the window was ready */
const pendingOpen = []
let win = null
let rendererReady = false

/* ------------------------------ window state ------------------------------ */

const stateFile = () => path.join(app.getPath('userData'), 'window-state.json')

function readState() {
  try { return JSON.parse(fsSync.readFileSync(stateFile(), 'utf8')) } catch { return null }
}
function writeState() {
  if (!win || win.isDestroyed()) return
  try {
    const b = win.getNormalBounds ? win.getNormalBounds() : win.getBounds()
    fsSync.writeFileSync(stateFile(), JSON.stringify({ ...b, maximized: win.isMaximized() }))
  } catch { /* not important enough to complain about */ }
}

/* -------------------------------- window --------------------------------- */

function createWindow() {
  const st = readState()
  win = new BrowserWindow({
    width: st?.width || 1420,
    height: st?.height || 900,
    x: st?.x,
    y: st?.y,
    minWidth: 860,
    minHeight: 560,
    show: false,
    title: 'Lexicon',
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    trafficLightPosition: { x: 14, y: 15 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#14161a' : '#f6f3ec',
    vibrancy: isMac ? 'sidebar' : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: true,
      webSecurity: true,
    },
  })

  if (st?.maximized) win.maximize()

  if (isDev) win.loadURL(DEV_URL)
  else win.loadFile(INDEX_HTML)

  if (process.env.LEXICON_TEST_DIR) {
    win.webContents.on('console-message', (_e, level, message, line, source) => {
      if (level >= 2) console.log(`RENDERER[${level}] ${message} (${String(source).split('/').pop()}:${line})`)
    })
  }

  win.once('ready-to-show', () => {
    win.show()
    // test aid: LEXICON_TEST_EVAL='<js>' runs JS in the page and logs the result
    if (process.env.LEXICON_TEST_EVAL) {
      setTimeout(async () => {
        try {
          const out = await win.webContents.executeJavaScript(process.env.LEXICON_TEST_EVAL, true)
          console.log('TEST_RESULT ' + JSON.stringify(out))
        } catch (e) { console.log('TEST_ERROR ' + (e?.message || e)) }
        if (!process.env.LEXICON_SHOT) app.quit()
      }, Number(process.env.LEXICON_TEST_DELAY || 6000))
    }
    // test aid: LEXICON_SHOT=/path/shot.png grabs the window and exits
    if (process.env.LEXICON_SHOT) {
      const delay = Number(process.env.LEXICON_SHOT_DELAY || 3500)
      setTimeout(async () => {
        try {
          const img = await win.webContents.capturePage()
          fsSync.writeFileSync(process.env.LEXICON_SHOT, img.toPNG())
        } catch (e) { console.error('capture failed', e) }
        if (process.env.LEXICON_SHOT_QUIT !== '0') app.quit()
      }, delay)
    }
  })
  win.on('resize', writeState)
  win.on('move', writeState)
  win.on('close', writeState)
  win.on('closed', () => { win = null; rendererReady = false })

  // keep the renderer informed about fullscreen so it can adjust the title bar
  const sendFs = () => send('lex:fullscreen', win?.isFullScreen() ?? false)
  win.on('enter-full-screen', sendFs)
  win.on('leave-full-screen', sendFs)

  // external links open in the user's browser, never in the app frame
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    const own = isDev ? DEV_URL : 'file://'
    if (!url.startsWith(own)) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url) }
  })

  Menu.setApplicationMenu(buildMenu({ send, openDialog, isMac }))
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
}

/** menu items talk to the renderer through one command channel */
function command(id, arg) { send('lex:command', { id, arg }) }

/* ------------------------------ opening files ----------------------------- */

const FILTERS = [
  { name: 'All readable documents', extensions: ['pdf', 'epub', 'docx', 'doc', 'md', 'markdown', 'txt', 'text', 'html', 'htm', 'xhtml', 'rtf', 'csv', 'cbz', 'cbr'] },
  { name: 'PDF', extensions: ['pdf'] },
  { name: 'EPUB', extensions: ['epub'] },
  { name: 'Word', extensions: ['docx', 'doc'] },
  { name: 'Text & Markdown', extensions: ['md', 'markdown', 'txt', 'text', 'rtf', 'csv'] },
  { name: 'Web pages', extensions: ['html', 'htm', 'xhtml'] },
  { name: 'Comics', extensions: ['cbz', 'cbr'] },
]

async function openDialog() {
  const r = await dialog.showOpenDialog(win, {
    title: 'Open documents',
    properties: ['openFile', 'multiSelections'],
    filters: FILTERS,
    message: 'Documents stay where they are — Lexicon reads them in place.',
  })
  if (!r.canceled && r.filePaths.length) deliver(r.filePaths)
}

function deliver(paths) {
  const list = paths.filter(Boolean)
  if (!list.length) return
  for (const p of list) app.addRecentDocument(p)
  if (rendererReady) send('lex:open-paths', list)
  else pendingOpen.push(...list)
}

app.on('open-file', (e, p) => { e.preventDefault(); deliver([p]) })

// files passed on the command line (also how Windows/Linux hand over documents)
function argvPaths(argv) {
  return argv.slice(isDev ? 2 : 1).filter((a) => !a.startsWith('-') && fsSync.existsSync(a) && fsSync.statSync(a).isFile())
}

/* --------------------------------- ipc ----------------------------------- */

ipcMain.handle('lex:ready', () => {
  rendererReady = true
  // test aid: LEXICON_TEST_OPEN="a.pdf,b.epub" opens files as if Finder had
  const forced = (process.env.LEXICON_TEST_OPEN || '').split(',').map((s) => s.trim()).filter(Boolean)
  const queued = [...pendingOpen, ...argvPaths(process.argv), ...forced]
  pendingOpen.length = 0
  return {
    platform: process.platform,
    version: app.getVersion(),
    packaged: app.isPackaged,
    userData: app.getPath('userData'),
    fullscreen: win?.isFullScreen() ?? false,
    openPaths: Array.from(new Set(queued)),
  }
})

ipcMain.handle('lex:pick-files', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Add documents',
    properties: ['openFile', 'multiSelections'],
    filters: FILTERS,
  })
  if (r.canceled) return []
  for (const p of r.filePaths) app.addRecentDocument(p)
  return r.filePaths
})

ipcMain.handle('lex:read-file', async (_e, filePath) => {
  const st = await fs.stat(filePath)
  const buf = await fs.readFile(filePath)
  return {
    path: filePath,
    name: path.basename(filePath),
    size: st.size,
    mtimeMs: st.mtimeMs,
    // transferred as a Uint8Array; the renderer wraps it in a File
    data: new Uint8Array(buf),
  }
})

ipcMain.handle('lex:stat-file', async (_e, filePath) => {
  try {
    const st = await fs.stat(filePath)
    return { exists: st.isFile(), size: st.size, mtimeMs: st.mtimeMs }
  } catch { return { exists: false } }
})

ipcMain.handle('lex:save-file', async (_e, { defaultName, data, filters }) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'Export',
    defaultPath: path.join(app.getPath('downloads'), defaultName || 'export.txt'),
    filters: filters?.length ? filters : undefined,
  })
  if (r.canceled || !r.filePath) return { saved: false }
  await fs.writeFile(r.filePath, Buffer.from(data))
  return { saved: true, path: r.filePath }
})

ipcMain.handle('lex:reveal', async (_e, filePath) => {
  if (!filePath) return false
  shell.showItemInFolder(filePath)
  return true
})

ipcMain.handle('lex:open-external', async (_e, url) => {
  if (/^https?:/i.test(url)) { await shell.openExternal(url); return true }
  return false
})

ipcMain.handle('lex:relocate', async (_e, name) => {
  const r = await dialog.showOpenDialog(win, {
    title: `Locate “${name}”`,
    message: 'The file has moved. Point Lexicon at it again and your annotations reattach.',
    properties: ['openFile'],
    filters: FILTERS,
  })
  return r.canceled ? null : r.filePaths[0]
})

ipcMain.handle('lex:confirm', async (_e, { message, detail, confirmLabel, destructive }) => {
  const r = await dialog.showMessageBox(win, {
    type: destructive ? 'warning' : 'question',
    buttons: [confirmLabel || 'OK', 'Cancel'],
    defaultId: 0,
    cancelId: 1,
    message,
    detail,
  })
  return r.response === 0
})

/** test aid: real input events, so hover behaviour can be verified faithfully */
ipcMain.handle('lex:test-input', async (_e, ev) => {
  if (!process.env.LEXICON_TEST_DIR || !win) return false
  win.webContents.sendInputEvent({ button: 'left', clickCount: 1, ...ev })
  return true
})

/** test aid: window.__lexTest.shot('name') when LEXICON_TEST_DIR is set */
ipcMain.handle('lex:test-shot', async (_e, name) => {
  const dir = process.env.LEXICON_TEST_DIR
  if (!dir || !win) return null
  const img = await win.webContents.capturePage()
  const file = path.join(dir, `${String(name).replace(/[^\w.-]+/g, '-')}.png`)
  await fs.writeFile(file, img.toPNG())
  return file
})

ipcMain.on('lex:set-title', (_e, title) => {
  if (win && !win.isDestroyed()) win.setTitle(title ? `${title} — Lexicon` : 'Lexicon')
})

ipcMain.on('lex:set-theme', (_e, dark) => {
  if (win && !win.isDestroyed()) win.setBackgroundColor(dark ? '#14161a' : '#f6f3ec')
})

ipcMain.on('lex:badge', (_e, count) => {
  if (isMac) app.setBadgeCount(Number(count) || 0)
})

/* --------------------------------- lifecycle ------------------------------ */

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) app.quit()

app.on('second-instance', (_e, argv) => {
  if (win) { if (win.isMinimized()) win.restore(); win.focus() }
  deliver(argvPaths(argv))
})

app.whenReady().then(() => {
  app.setAboutPanelOptions({
    applicationName: 'Lexicon',
    applicationVersion: app.getVersion(),
    copyright: 'A local-first reader and notebook. Your documents never leave this machine.',
  })
  createWindow()
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow() })
})

app.on('window-all-closed', () => { if (!isMac) app.quit() })

// export for the menu module
module.exports = { command }
