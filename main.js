const {
  app,
  BaseWindow,
  Menu,
  Tray,
  WebContentsView,
  dialog,
  ipcMain,
  nativeImage,
  powerSaveBlocker,
  screen,
  session,
  shell,
} = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const OFFICE_APPS = {
  home: { label: 'Home', url: 'https://m365.cloud.microsoft' },
  outlook: { label: 'Outlook', url: 'https://outlook.office.com/mail/' },
  word: { label: 'Word', url: 'https://word.cloud.microsoft/' },
  excel: { label: 'Excel', url: 'https://excel.cloud.microsoft/' },
  powerpoint: { label: 'PowerPoint', url: 'https://powerpoint.cloud.microsoft/' },
  onedrive: { label: 'OneDrive', url: 'https://onedrive.live.com/' },
};

const ICON_PATH = path.join(__dirname, 'assets', 'icon.png');
const IS_SNAP = Boolean(process.env.SNAP);
const LAUNCH_SCRIPT = path.join(__dirname, 'launch.sh');
const STATE_PATH = path.join(app.getPath('userData'), 'window-state.json');
const AUTOSTART_DIR = path.join(os.homedir(), '.config', 'autostart');
const AUTOSTART_FILE = path.join(AUTOSTART_DIR, 'office-wayland.desktop');

if (process.platform === 'linux') {
  if (process.env.WAYLAND_DISPLAY || process.env.XDG_SESSION_TYPE === 'wayland') {
    app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
  }
  app.commandLine.appendSwitch('enable-features', 'WebRTCPipeWireCapturer');
  app.commandLine.appendSwitch('enable-webrtc-pipewire-capturer');
}

const ALLOWED_HOST_SUFFIXES = [
  'cloud.microsoft',
  'microsoft.com',
  'microsoftonline.com',
  'microsoft.net',
  'office.com',
  'office365.com',
  'office.net',
  'live.com',
  'live.net',
  'windows.net',
  'sharepoint.com',
  'onedrive.com',
  'onedrive.live.com',
  'msauth.net',
  'msftauth.net',
  'svc.ms',
];

const ALLOWED_PERMISSIONS = new Set([
  'media',
  'notifications',
  'clipboard-read',
  'clipboard-sanitized-write',
  'fullscreen',
  'openExternal',
]);

const TITLEBAR_HEIGHT = 38;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2.5;
const ZOOM_STEP = 0.1;

let mainWindow = null;
let titlebarView = null;
let appView = null;
const tabViews = new Map();
const tabHibernateTimers = new Map();
const tabLastUrls = new Map();
const TAB_HIBERNATE_MS = 10 * 60 * 1000;
const PINNED_TABS = new Set(['outlook']);
let tray = null;
let baseTrayIcon = null;
let badgeTrayIcon = null;
let isQuitting = false;
let activeApp = 'home';
let alwaysOnTop = false;
let keepAwake = false;
let startMinimized = false;
let zoomFactor = 1.0;
let unreadCount = 0;
let sleepBlockerId = null;

function isAllowedUrl(urlString) {
  if (!urlString) return false;
  try {
    const parsed = new URL(urlString);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_HOST_SUFFIXES.some((s) => host === s || host.endsWith('.' + s));
  } catch {
    return false;
  }
}

function loadState() {
  try {
    const d = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
    const z = Number(d.zoomFactor);
    return {
      width: Number(d.width) || 1320,
      height: Number(d.height) || 840,
      x: typeof d.x === 'number' ? d.x : undefined,
      y: typeof d.y === 'number' ? d.y : undefined,
      maximized: Boolean(d.maximized),
      activeApp: OFFICE_APPS[d.activeApp] ? d.activeApp : 'home',
      alwaysOnTop: Boolean(d.alwaysOnTop),
      keepAwake: Boolean(d.keepAwake),
      startMinimized: Boolean(d.startMinimized),
      zoomFactor: Number.isFinite(z) ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z)) : 1.0,
    };
  } catch {
    return {
      width: 1320,
      height: 840,
      maximized: false,
      activeApp: 'home',
      alwaysOnTop: false,
      keepAwake: false,
      startMinimized: false,
      zoomFactor: 1.0,
    };
  }
}

function saveState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    const bounds = mainWindow.getNormalBounds();
    fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
    fs.writeFileSync(
      STATE_PATH,
      JSON.stringify(
        {
          ...bounds,
          maximized: mainWindow.isMaximized(),
          activeApp,
          alwaysOnTop,
          keepAwake,
          startMinimized,
          zoomFactor: Math.round(zoomFactor * 100) / 100,
        },
        null,
        2
      )
    );
  } catch (err) {
    console.error('[office-wayland] Failed to save window state:', err.message);
  }
}

function isAutostartEnabled() {
  if (IS_SNAP) return false;
  return fs.existsSync(AUTOSTART_FILE);
}

function writeAutostartFile() {
  if (IS_SNAP) return;
  fs.mkdirSync(AUTOSTART_DIR, { recursive: true });
  const execLine = startMinimized ? `${LAUNCH_SCRIPT} --minimized` : LAUNCH_SCRIPT;
  fs.writeFileSync(
    AUTOSTART_FILE,
    [
      '[Desktop Entry]',
      'Type=Application',
      'Name=Microsoft 365 Wayland',
      'Comment=Unofficial Microsoft 365 desktop client for Linux',
      `Exec=${execLine}`,
      `Icon=${ICON_PATH}`,
      'Terminal=false',
      'Categories=Office;Network;',
      'X-GNOME-Autostart-enabled=true',
      '',
    ].join('\n'),
    'utf8'
  );
}

function toggleAutostart() {
  try {
    if (isAutostartEnabled()) fs.unlinkSync(AUTOSTART_FILE);
    else writeAutostartFile();
  } catch (err) {
    console.error('[office-wayland] Failed to update autostart:', err.message);
  }
  buildAppMenu();
  updateTrayMenu();
}

function toggleStartMinimized() {
  startMinimized = !startMinimized;
  saveState();
  if (isAutostartEnabled()) {
    try { writeAutostartFile(); } catch (err) { console.error(err.message); }
  }
  buildAppMenu();
  updateTrayMenu();
}

function setKeepAwake(enabled) {
  keepAwake = Boolean(enabled);
  if (keepAwake) {
    if (sleepBlockerId === null || !powerSaveBlocker.isStarted(sleepBlockerId)) {
      sleepBlockerId = powerSaveBlocker.start('prevent-display-sleep');
    }
  } else if (sleepBlockerId !== null) {
    if (powerSaveBlocker.isStarted(sleepBlockerId)) powerSaveBlocker.stop(sleepBlockerId);
    sleepBlockerId = null;
  }
  saveState();
  buildAppMenu();
  updateTrayMenu();
}

function setAlwaysOnTop(enabled) {
  alwaysOnTop = Boolean(enabled);
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setAlwaysOnTop(alwaysOnTop);
  saveState();
  sendTitlebarState();
  buildAppMenu();
  updateTrayMenu();
}

function createTabView(key) {
  const view = new WebContentsView({
    webPreferences: { partition: 'persist:office', contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true, backgroundThrottling: true },
  });
  view.webContents.on('did-finish-load', () => { view.webContents.setZoomFactor(zoomFactor); if (view === appView) { scheduleLayout(); sendTitlebarState(); } });
  view.webContents.on('did-navigate', () => { if (view === appView) sendTitlebarState(); });
  view.webContents.on('did-navigate-in-page', () => { if (view === appView) sendTitlebarState(); });
  view.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || (!input.control && !input.meta)) return;
    if (input.key === '=' || input.key === '+') { event.preventDefault(); applyZoom(zoomFactor + ZOOM_STEP); }
    else if (input.key === '-') { event.preventDefault(); applyZoom(zoomFactor - ZOOM_STEP); }
    else if (input.key === '0') { event.preventDefault(); applyZoom(1.0); }
    else if (/^[1-9]$/.test(input.key)) { const keys = Object.keys(OFFICE_APPS); const target = keys[Number(input.key) - 1]; if (target) { event.preventDefault(); switchOfficeApp(target); } }
  });
  view.webContents.on('page-title-updated', (_e, title) => {
    const clean = title || 'Microsoft 365';
    if (view === appView && mainWindow && !mainWindow.isDestroyed()) mainWindow.setTitle(clean);
    if (key === 'outlook' || view === appView) updateUnreadIndicator(clean);
  });
  view.webContents.setUserAgent(buildUserAgent(view.webContents.getUserAgent()));
  view.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedUrl(url)) {
      if (/login\.(microsoftonline|live)\.com/i.test(url)) {
        return { action: 'allow' };
      }
      const matchTab = /outlook\.(office|live)\.com/i.test(url) ? 'outlook'
        : /word\.cloud\.microsoft/i.test(url) ? 'word'
        : /excel\.cloud\.microsoft/i.test(url) ? 'excel'
        : /powerpoint\.cloud\.microsoft/i.test(url) ? 'powerpoint'
        : /onedrive\.live\.com/i.test(url) ? 'onedrive'
        : /m365\.cloud\.microsoft/i.test(url) ? 'home'
        : null;
      if (matchTab) {
        switchOfficeApp(matchTab);
        const tv = tabViews.get(matchTab);
        if (tv && !tv.webContents.isDestroyed()) tv.webContents.loadURL(url);
      } else {
        view.webContents.loadURL(url);
      }
      return { action: 'deny' };
    }
    shell.openExternal(url).catch((err) => console.error('[office-wayland] openExternal failed:', err.message));
    return { action: 'deny' };
  });
  mainWindow.contentView.addChildView(view);
  tabViews.set(key, view);
  view.webContents.loadURL(tabLastUrls.get(key) || OFFICE_APPS[key].url);
  return view;
}

function clearHibernateTimer(key) {
  const t = tabHibernateTimers.get(key);
  if (t) { clearTimeout(t); tabHibernateTimers.delete(key); }
}

function hibernateTab(key) {
  clearHibernateTimer(key);
  if (key === activeApp || PINNED_TABS.has(key)) return;
  const view = tabViews.get(key);
  if (!view) return;
  tabViews.delete(key);
  try {
    if (!view.webContents.isDestroyed()) {
      const currentUrl = view.webContents.getURL();
      if (currentUrl && isAllowedUrl(currentUrl)) tabLastUrls.set(key, currentUrl);
    }
  } catch {}
  try { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.contentView.removeChildView(view); } catch {}
  try { if (!view.webContents.isDestroyed()) view.webContents.close(); } catch {}
}

function showTabView(key) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  clearHibernateTimer(key);
  const view = tabViews.has(key) ? tabViews.get(key) : createTabView(key);
  appView = view;
  for (const [k, v] of tabViews.entries()) {
    if (v && !v.webContents.isDestroyed()) v.setVisible(k === key);
    if (k !== key && !PINNED_TABS.has(k) && !tabHibernateTimers.has(k)) {
      tabHibernateTimers.set(k, setTimeout(() => hibernateTab(k), TAB_HIBERNATE_MS));
    }
  }
  scheduleLayout();
}

function switchOfficeApp(key) {
  if (!OFFICE_APPS[key]) return;
  activeApp = key;
  showTabView(key);
  saveState();
  sendTitlebarState();
  buildAppMenu();
  updateTrayMenu();
}

function applyZoom(nextZoom) {
  zoomFactor = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(nextZoom * 100) / 100));
  for (const v of tabViews.values()) {
    if (v && !v.webContents.isDestroyed()) v.webContents.setZoomFactor(zoomFactor);
  }
  saveState();
}

function buildBadgeIcon(icon24) {
  const { width: w, height: h } = icon24.getSize();
  const bitmap = Buffer.from(icon24.toBitmap());
  const cx = w - 5;
  const cy = 5;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dist = Math.hypot(x - cx, y - cy);
      if (dist <= 4.6) {
        const i = (y * w + x) * 4;
        if (dist <= 3.5) {
          bitmap[i] = 0x35;
          bitmap[i + 1] = 0x39;
          bitmap[i + 2] = 0xe5;
          bitmap[i + 3] = 0xff;
        } else {
          bitmap[i] = 0x1f;
          bitmap[i + 1] = 0x1f;
          bitmap[i + 2] = 0x1f;
          bitmap[i + 3] = 0xff;
        }
      }
    }
  }
  return nativeImage.createFromBitmap(bitmap, { width: w, height: h });
}

function updateUnreadIndicator(title) {
  const m = typeof title === 'string' ? title.match(/^\((\d+)\)\s*/) : null;
  const next = m ? parseInt(m[1], 10) : 0;
  if (next === unreadCount) return;
  unreadCount = next;
  if (!tray) return;
  if (unreadCount > 0) {
    tray.setToolTip(`Microsoft 365 — ${unreadCount} unread`);
    if (badgeTrayIcon) tray.setImage(badgeTrayIcon);
  } else {
    tray.setToolTip('Microsoft 365');
    if (baseTrayIcon) tray.setImage(baseTrayIcon);
  }
}

async function clearCacheAndReset() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const res = await dialog.showMessageBox(mainWindow, {
    type: 'warning',
    buttons: ['Cancel', 'Clear & Reload'],
    defaultId: 0,
    cancelId: 0,
    title: 'Clear Cache & Sign Out',
    message: 'Reset Microsoft 365 session and cached data?',
    detail: 'This clears cookies, local storage, service workers, and HTTP cache, then reloads sign-in.',
  });
  if (res.response !== 1) return;
  const s = session.fromPartition('persist:office');
  await s.clearStorageData({ storages: ['cookies', 'localstorage', 'serviceworkers', 'cachestorage', 'indexeddb'] });
  await s.clearCache();
  unreadCount = 0;
  if (tray) {
    tray.setToolTip('Microsoft 365');
    if (baseTrayIcon) tray.setImage(baseTrayIcon);
  }
  if (appView && !appView.webContents.isDestroyed()) appView.webContents.loadURL(OFFICE_APPS[activeApp].url);
}

function sendTitlebarState() {
  if (!titlebarView || titlebarView.webContents.isDestroyed()) return;
  const nav = appView && !appView.webContents.isDestroyed() ? appView.webContents.navigationHistory : null;
  titlebarView.webContents.send('window:state', {
    canGoBack: nav ? nav.canGoBack() : false,
    canGoForward: nav ? nav.canGoForward() : false,
    activeApp,
    alwaysOnTop,
  });
}

function buildUserAgent(defaultUA) {
  return defaultUA
    .replace(/\sElectron\/[^\s]+/i, '')
    .replace(/\soffice-wayland\/[^\s]+/i, '')
    .trim();
}

function configurePermissions(targetSession) {
  targetSession.setPermissionCheckHandler((_wc, permission, origin) => {
    if (!ALLOWED_PERMISSIONS.has(permission)) return false;
    return !origin || isAllowedUrl(origin);
  });
  targetSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    const origin = details?.requestingUrl || wc?.getURL() || '';
    callback(ALLOWED_PERMISSIONS.has(permission) && (!origin || isAllowedUrl(origin)));
  });
}

function buildAppMenu() {
  const appItems = Object.entries(OFFICE_APPS).map(([key, info]) => ({
    label: info.label,
    type: 'radio',
    checked: activeApp === key,
    click: () => switchOfficeApp(key),
  }));

  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'Office',
        submenu: [
          ...appItems,
          { type: 'separator' },
          { label: 'Always on top', type: 'checkbox', checked: alwaysOnTop, click: (i) => setAlwaysOnTop(i.checked) },
          { label: 'Keep screen awake', type: 'checkbox', checked: keepAwake, click: (i) => setKeepAwake(i.checked) },
          { label: 'Launch at login', type: 'checkbox', enabled: !IS_SNAP, checked: isAutostartEnabled(), click: toggleAutostart },
          { label: 'Start minimized to tray', type: 'checkbox', enabled: !IS_SNAP, checked: startMinimized, click: toggleStartMinimized },
          { type: 'separator' },
          { label: 'Zoom In', accelerator: 'CmdOrCtrl+=', click: () => applyZoom(zoomFactor + ZOOM_STEP) },
          { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: () => applyZoom(zoomFactor - ZOOM_STEP) },
          { label: 'Reset Zoom', accelerator: 'CmdOrCtrl+0', click: () => applyZoom(1.0) },
          { type: 'separator' },
          { label: 'Clear Cache & Sign Out...', click: clearCacheAndReset },
          { type: 'separator' },
          { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => appView && appView.webContents.reload() },
          { label: 'Toggle DevTools', accelerator: 'CmdOrCtrl+Shift+I', click: () => appView && appView.webContents.toggleDevTools() },
          { type: 'separator' },
          { label: 'Quit', accelerator: 'CmdOrCtrl+Q', click: () => { isQuitting = true; app.quit(); } },
        ],
      },
      { role: 'editMenu' },
      { role: 'windowMenu' },
    ])
  );
}

function updateTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Show Microsoft 365', click: () => mainWindow && (mainWindow.show(), mainWindow.focus()) },
      {
        label: 'Apps',
        submenu: Object.entries(OFFICE_APPS).map(([key, info]) => ({
          label: info.label,
          type: 'radio',
          checked: activeApp === key,
          click: () => switchOfficeApp(key),
        })),
      },
      { type: 'separator' },
      { label: 'Always on top', type: 'checkbox', checked: alwaysOnTop, click: (i) => setAlwaysOnTop(i.checked) },
      { label: 'Keep screen awake', type: 'checkbox', checked: keepAwake, click: (i) => setKeepAwake(i.checked) },
      { label: 'Launch at login', type: 'checkbox', enabled: !IS_SNAP, checked: isAutostartEnabled(), click: toggleAutostart },
      { label: 'Start minimized to tray', type: 'checkbox', enabled: !IS_SNAP, checked: startMinimized, click: toggleStartMinimized },
      { type: 'separator' },
      { label: 'Reload', click: () => appView && appView.webContents.reload() },
      { label: 'Clear Cache & Sign Out...', click: clearCacheAndReset },
      { type: 'separator' },
      { label: 'Quit', click: () => { isQuitting = true; app.quit(); } },
    ])
  );
}

function createTray() {
  try {
    baseTrayIcon = nativeImage.createFromPath(ICON_PATH).resize({ width: 24, height: 24 });
    badgeTrayIcon = buildBadgeIcon(baseTrayIcon);
    tray = new Tray(baseTrayIcon);
    tray.setToolTip('Microsoft 365');
    tray.on('click', () => {
      if (!mainWindow) return;
      if (mainWindow.isVisible()) mainWindow.hide();
      else { mainWindow.show(); mainWindow.focus(); }
    });
    updateTrayMenu();
  } catch (err) {
    console.warn('[office-wayland] Tray unavailable:', err.message);
  }
}

function layoutViews() {
  if (!mainWindow || mainWindow.isDestroyed() || !titlebarView || !appView) return;
  const { width, height } = mainWindow.getContentBounds();
  titlebarView.setBounds({ x: 0, y: 0, width: Math.max(0, width), height: TITLEBAR_HEIGHT });
  appView.setBounds({ x: 0, y: TITLEBAR_HEIGHT, width: Math.max(0, width), height: Math.max(0, height - TITLEBAR_HEIGHT) });
}

function scheduleLayout() {
  layoutViews();
  setTimeout(layoutViews, 50);
  setTimeout(layoutViews, 150);
}

function clampToWorkArea(state) {
  const workArea = screen.getPrimaryDisplay().workArea;
  const width = Math.min(state.width, workArea.width);
  const height = Math.min(state.height, workArea.height);
  let x = state.x;
  let y = state.y;
  if (typeof x !== 'number' || x < workArea.x || x + width > workArea.x + workArea.width) {
    x = workArea.x + Math.round((workArea.width - width) / 2);
  }
  if (typeof y !== 'number' || y < workArea.y || y + height > workArea.y + workArea.height) {
    y = workArea.y + Math.round((workArea.height - height) / 2);
  }
  return { ...state, width, height, x, y };
}

function createMainWindow() {
  const state = clampToWorkArea(loadState());
  activeApp = state.activeApp;
  alwaysOnTop = state.alwaysOnTop;
  keepAwake = state.keepAwake;
  startMinimized = state.startMinimized;
  zoomFactor = state.zoomFactor;

  const officeSession = session.fromPartition('persist:office');
  configurePermissions(officeSession);

  const launchMinimized = process.argv.includes('--minimized');
  mainWindow = new BaseWindow({
    width: state.width,
    height: state.height,
    x: state.x,
    y: state.y,
    minWidth: 820,
    minHeight: 580,
    title: 'Microsoft 365',
    icon: ICON_PATH,
    backgroundColor: '#1f1f1f',
    frame: false,
    show: !launchMinimized,
  });

  if (alwaysOnTop) mainWindow.setAlwaysOnTop(true);
  if (keepAwake) sleepBlockerId = powerSaveBlocker.start('prevent-display-sleep');

  titlebarView = new WebContentsView({
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, 'titlebar-preload.js'),
    },
  });

  mainWindow.contentView.addChildView(titlebarView);
  showTabView(activeApp);
  titlebarView.webContents.loadFile(path.join(__dirname, 'titlebar.html'));

  for (const ch of ['window:minimize', 'window:toggle-maximize', 'window:close', 'window:toggle-always-on-top', 'nav:back', 'nav:forward', 'nav:reload', 'nav:open-external', 'office:switch']) {
    ipcMain.removeAllListeners(ch);
  }
  ipcMain.on('window:minimize', () => mainWindow && !mainWindow.isDestroyed() && mainWindow.minimize());
  ipcMain.on('window:toggle-maximize', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.on('window:close', () => mainWindow && !mainWindow.isDestroyed() && mainWindow.close());
  ipcMain.on('window:toggle-always-on-top', () => setAlwaysOnTop(!alwaysOnTop));
  ipcMain.on('nav:back', () => appView && appView.webContents.navigationHistory.canGoBack() && appView.webContents.navigationHistory.goBack());
  ipcMain.on('nav:forward', () => appView && appView.webContents.navigationHistory.canGoForward() && appView.webContents.navigationHistory.goForward());
  ipcMain.on('nav:reload', () => appView && appView.webContents.reload());
  ipcMain.on('nav:open-external', () => { const u = appView && !appView.webContents.isDestroyed() ? appView.webContents.getURL() : ''; if (u && /^https?:\/\//i.test(u)) shell.openExternal(u).catch(() => {}); });
  ipcMain.on('office:switch', (_e, key) => switchOfficeApp(key));

  const sendMaxState = () => {
    if (!mainWindow || mainWindow.isDestroyed() || !titlebarView || titlebarView.webContents.isDestroyed()) return;
    titlebarView.webContents.send('window:maximized', mainWindow.isMaximized());
  };

  mainWindow.on('maximize', () => { scheduleLayout(); sendMaxState(); });
  mainWindow.on('unmaximize', () => { scheduleLayout(); sendMaxState(); });
  mainWindow.on('restore', scheduleLayout);
  mainWindow.on('show', scheduleLayout);
  mainWindow.on('enter-full-screen', scheduleLayout);
  mainWindow.on('leave-full-screen', scheduleLayout);
  mainWindow.on('resize', () => { scheduleLayout(); saveState(); });
  mainWindow.on('resized', () => { scheduleLayout(); saveState(); });
  mainWindow.on('move', saveState);
  mainWindow.once('ready-to-show', scheduleLayout);
  mainWindow.on('close', (e) => {
    saveState();
    if (!isQuitting && tray) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  titlebarView.webContents.once('did-finish-load', () => { scheduleLayout(); sendMaxState(); sendTitlebarState(); });

  if (state.maximized && !launchMinimized) mainWindow.maximize();

  buildAppMenu();
  createTray();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
  app.whenReady().then(() => {
    app.setAppUserModelId('local.office-wayland');
    createMainWindow();
  });
  app.on('before-quit', () => {
    isQuitting = true;
    saveState();
    if (sleepBlockerId !== null && powerSaveBlocker.isStarted(sleepBlockerId)) powerSaveBlocker.stop(sleepBlockerId);
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
