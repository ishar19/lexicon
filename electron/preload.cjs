/**
 * The only bridge between the renderer and the machine. Nothing else is
 * exposed: no node, no fs, no require.
 */
const { contextBridge, ipcRenderer, webUtils } = require('electron')

const listeners = {
  command: new Set(),
  openPaths: new Set(),
  fullscreen: new Set(),
}

ipcRenderer.on('lex:command', (_e, payload) => listeners.command.forEach((f) => f(payload)))
ipcRenderer.on('lex:open-paths', (_e, paths) => listeners.openPaths.forEach((f) => f(paths)))
ipcRenderer.on('lex:fullscreen', (_e, v) => listeners.fullscreen.forEach((f) => f(v)))

const sub = (set) => (fn) => { set.add(fn); return () => set.delete(fn) }

contextBridge.exposeInMainWorld('lexicon', {
  desktop: true,
  platform: process.platform,

  /** must be called once the UI is mounted; returns environment + queued files */
  ready: () => ipcRenderer.invoke('lex:ready'),

  pickFiles: () => ipcRenderer.invoke('lex:pick-files'),
  readFile: (path) => ipcRenderer.invoke('lex:read-file', path),
  statFile: (path) => ipcRenderer.invoke('lex:stat-file', path),
  saveFile: (opts) => ipcRenderer.invoke('lex:save-file', opts),
  reveal: (path) => ipcRenderer.invoke('lex:reveal', path),
  openExternal: (url) => ipcRenderer.invoke('lex:open-external', url),
  relocate: (name) => ipcRenderer.invoke('lex:relocate', name),
  confirm: (opts) => ipcRenderer.invoke('lex:confirm', opts),

  setTitle: (title) => ipcRenderer.send('lex:set-title', title),
  setTheme: (dark) => ipcRenderer.send('lex:set-theme', !!dark),
  setBadge: (n) => ipcRenderer.send('lex:badge', n),

  /** real filesystem path of a dropped File (Electron 32+ removed File.path) */
  pathForFile: (file) => {
    try { return webUtils.getPathForFile(file) || '' } catch { return file?.path || '' }
  },

  onCommand: sub(listeners.command),
  onOpenPaths: sub(listeners.openPaths),
  onFullscreen: sub(listeners.fullscreen),
})

// only present while driving the app in a test run
if (process.env.LEXICON_TEST_DIR) {
  contextBridge.exposeInMainWorld('__lexTest', {
    shot: (name) => ipcRenderer.invoke('lex:test-shot', name),
    move: (x, y) => ipcRenderer.invoke('lex:test-input', { type: 'mouseMove', x: Math.round(x), y: Math.round(y) }),
    press: (x, y) => ipcRenderer.invoke('lex:test-input', { type: 'mouseDown', x: Math.round(x), y: Math.round(y) })
      .then(() => ipcRenderer.invoke('lex:test-input', { type: 'mouseUp', x: Math.round(x), y: Math.round(y) })),
  })
}
