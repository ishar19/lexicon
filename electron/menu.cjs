/**
 * The Mac menu bar. Every item either does something the main process owns
 * (open a file, quit) or sends a command id to the renderer, which maps it onto
 * the same actions the in-app command palette uses.
 */
const { app, shell } = require('electron')

function buildMenu({ send, openDialog, isMac }) {
  const cmd = (id, arg) => () => send('lex:command', { id, arg })

  const colours = ['Yellow', 'Green', 'Blue', 'Pink', 'Purple', 'Orange', 'Red', 'Teal']

  const template = [
    ...(isMac ? [{
      label: 'Lexicon',
      submenu: [
        { role: 'about', label: 'About Lexicon' },
        { type: 'separator' },
        { label: 'Settings…', accelerator: 'Cmd+,', click: cmd('settings') },
        { label: 'Keyboard Shortcuts', accelerator: 'Cmd+/', click: cmd('shortcuts') },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit', label: 'Quit Lexicon' },
      ],
    }] : []),

    {
      label: 'File',
      submenu: [
        { label: 'Open…', accelerator: 'CmdOrCtrl+O', click: () => openDialog() },
        { role: 'recentDocuments', label: 'Open Recent', submenu: [{ role: 'clearRecentDocuments', label: 'Clear Menu' }] },
        { type: 'separator' },
        { label: 'Library', accelerator: 'CmdOrCtrl+Shift+L', click: cmd('library') },
        { label: 'New Note', accelerator: 'CmdOrCtrl+Shift+N', click: cmd('new-note') },
        { type: 'separator' },
        { label: 'Export Annotations…', accelerator: 'CmdOrCtrl+Shift+S', click: cmd('export') },
        { label: 'Copy Citation', accelerator: 'CmdOrCtrl+Shift+K', click: cmd('copy-citation') },
        { label: 'Back Up Library…', click: cmd('backup') },
        { label: 'Restore from Backup…', click: cmd('restore') },
        { type: 'separator' },
        { label: 'Reveal Original in Finder', accelerator: 'CmdOrCtrl+Shift+R', click: cmd('reveal') },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },

    {
      label: 'Edit',
      submenu: [
        // the accelerator is displayed but not captured, so the renderer can
        // decide: native text undo inside a field, library undo everywhere else
        { label: 'Undo', accelerator: 'CmdOrCtrl+Z', registerAccelerator: false, click: cmd('undo') },
        { label: 'Redo', accelerator: 'CmdOrCtrl+Shift+Z', registerAccelerator: false, click: cmd('redo') },
        { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
        { type: 'separator' },
        { label: 'Find in Document…', accelerator: 'CmdOrCtrl+F', click: cmd('find') },
        { label: 'Search Library…', accelerator: 'CmdOrCtrl+Shift+F', click: cmd('find-library') },
        { label: 'Command Palette…', accelerator: 'CmdOrCtrl+K', click: cmd('palette') },
        ...(isMac ? [{ type: 'separator' }, { label: 'Speech', submenu: [{ role: 'startSpeaking' }, { role: 'stopSpeaking' }] }] : []),
      ],
    },

    {
      label: 'Annotate',
      submenu: [
        ...colours.map((name, i) => ({
          label: `Highlight in ${name}`,
          accelerator: `CmdOrCtrl+${i + 1}`,
          click: cmd('mark', i),
        })),
        { type: 'separator' },
        { label: 'Highlight with a Note', accelerator: 'CmdOrCtrl+Alt+N', click: cmd('mark-note') },
        { label: 'Start a Cross-Reference', accelerator: 'CmdOrCtrl+Alt+L', click: cmd('link') },
        // not Cmd+B: that belongs to bold in the note editor
        { label: 'Bookmark This Page', accelerator: 'CmdOrCtrl+Alt+B', click: cmd('bookmark') },
        { type: 'separator' },
        { label: 'Tools', submenu: [
          { label: 'Select Text — choose an action from the pop-up', accelerator: 'CmdOrCtrl+Alt+1', click: cmd('tool', 'select') },
          { label: 'Highlighter — mark on release', accelerator: 'CmdOrCtrl+Alt+2', click: cmd('tool', 'highlight') },
          { label: 'Underline', accelerator: 'CmdOrCtrl+Alt+3', click: cmd('tool', 'underline') },
          { label: 'Strikethrough', accelerator: 'CmdOrCtrl+Alt+4', click: cmd('tool', 'strike') },
          { label: 'Capture an Area', accelerator: 'CmdOrCtrl+Alt+5', click: cmd('tool', 'area') },
          { label: 'Draw', accelerator: 'CmdOrCtrl+Alt+6', click: cmd('tool', 'ink') },
          { label: 'Erase', accelerator: 'CmdOrCtrl+Alt+7', click: cmd('tool', 'erase') },
        ] },
      ],
    },

    {
      label: 'View',
      submenu: [
        { label: 'Contents', accelerator: 'CmdOrCtrl+Alt+O', click: cmd('panel', 'outline') },
        { label: 'Pages', accelerator: 'CmdOrCtrl+Alt+P', click: cmd('panel', 'thumbs') },
        { label: 'Annotations', accelerator: 'CmdOrCtrl+Alt+A', click: cmd('panel', 'anns') },
        { label: 'Notes', accelerator: 'CmdOrCtrl+Alt+M', click: cmd('panel', 'notes') },
        { label: 'References', accelerator: 'CmdOrCtrl+Alt+R', click: cmd('panel', 'links') },
        { label: 'Document Info', accelerator: 'CmdOrCtrl+Alt+I', click: cmd('panel', 'info') },
        { type: 'separator' },
        { label: 'Notes Pane', accelerator: 'CmdOrCtrl+Shift+E', click: cmd('notes-pane') },
        { label: 'Reference Map', accelerator: 'CmdOrCtrl+Shift+G', click: cmd('graph') },
        { label: 'Compare with Another Document…', click: cmd('compare') },
        { type: 'separator' },
        { label: 'Theme', submenu: [
          { label: 'Paper', click: cmd('theme', 'light') },
          { label: 'Sepia', click: cmd('theme', 'sepia') },
          { label: 'Graphite', click: cmd('theme', 'dark') },
          { label: 'Nocturne', click: cmd('theme', 'nocturne') },
          { type: 'separator' },
          { label: 'Cycle Theme', accelerator: 'CmdOrCtrl+Alt+T', click: cmd('theme-cycle') },
        ] },
        { label: 'Focus Mode', accelerator: 'CmdOrCtrl+Alt+F', click: cmd('focus') },
        { label: 'Reading Ruler', accelerator: 'CmdOrCtrl+Alt+U', click: cmd('ruler') },
        { type: 'separator' },
        { label: 'Zoom In', accelerator: 'CmdOrCtrl+Plus', click: cmd('zoom', 1) },
        { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: cmd('zoom', -1) },
        { label: 'Fit Width', accelerator: 'CmdOrCtrl+0', click: cmd('zoom', 'fit-width') },
        { label: 'Fit Page', accelerator: 'CmdOrCtrl+9', click: cmd('zoom', 'fit-page') },
        { label: 'Two-Page Spread', click: cmd('spread') },
        { label: 'Rotate Pages', accelerator: 'CmdOrCtrl+Alt+Right', click: cmd('rotate') },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { role: 'reload' },
        { role: 'toggleDevTools' },
      ],
    },

    {
      label: 'Go',
      submenu: [
        { label: 'Next Page', accelerator: 'CmdOrCtrl+Down', click: cmd('page', 1) },
        { label: 'Previous Page', accelerator: 'CmdOrCtrl+Up', click: cmd('page', -1) },
        { label: 'Beginning of Document', accelerator: 'CmdOrCtrl+Home', click: cmd('page', 'start') },
        { label: 'End of Document', accelerator: 'CmdOrCtrl+End', click: cmd('page', 'end') },
        { type: 'separator' },
        { label: 'Read Aloud', accelerator: 'CmdOrCtrl+Alt+S', click: cmd('speak') },
      ],
    },

    {
      role: 'window',
      submenu: [
        { role: 'minimize' }, { role: 'zoom' },
        ...(isMac ? [{ type: 'separator' }, { role: 'front' }] : [{ role: 'close' }]),
      ],
    },

    {
      role: 'help',
      submenu: [
        { label: 'Keyboard Shortcuts', click: cmd('shortcuts') },
        { label: 'Show the Library Folder', click: () => shell.openPath(app.getPath('userData')) },
      ],
    },
  ]

  const { Menu } = require('electron')
  return Menu.buildFromTemplate(template)
}

module.exports = { buildMenu }
