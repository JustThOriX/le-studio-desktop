'use strict';

const { app, BrowserWindow, WebContentsView, Menu, ipcMain, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { autoUpdater } = require('electron-updater');

const APP_NAME = 'Le Studio';
const APP_ID = 'fr.lestudio.boss';

// Le contenu du poste de pilotage est TOUJOURS chargé depuis le site en ligne.
const SITE_URL = 'https://le-studio-lgk2jf.freebuff.site/';
const SITE_ORIGIN = new URL(SITE_URL).origin;

const DEFAULT_CHROME_HEIGHT = 96;
const RETRY_DELAY_MS = 12000;
const PROBE_INTERVAL_MS = 20000;
const PROBE_TIMEOUT_MS = 7000;
const UPDATE_FIRST_DELAY_MS = 4000;
const UPDATE_PERIOD_MS = 6 * 60 * 60 * 1000;
const SMOKE_TIMEOUT_MS = 60000;
const SMOKE_UPDATE_TIMEOUT_MS = 240000;

function readArg(prefix) {
  const hit = process.argv.find((arg) => typeof arg === 'string' && arg.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : null;
}

// Modes de vérification automatique (utilisés par l'intégration continue).
const smokePath = readArg('--smoke-test=');
const smokeUpdatePath = readArg('--smoke-update=');
const smokeUpdateInstallPath = readArg('--smoke-update-install=');
const updateSmokePath = smokeUpdatePath || smokeUpdateInstallPath;

app.setName(APP_NAME);
app.setAppUserModelId(APP_ID);

let mainWindow = null;
let siteView = null;
let siteViewVisible = false;

let chromeHeight = DEFAULT_CHROME_HEIGHT;
let siteStatus = 'connecting'; // connecting | online | offline
let siteLoading = true;
let siteEverReady = false;

let retryTimer = null;
let probeTimer = null;
let probeBusy = false;
let probeFailures = 0;

let isQuitting = false;
let smokeDone = false;
let smokeTimer = null;

let updateState = {
  status: 'idle', // idle | unavailable | checking | downloading | downloaded | not-available | error
  version: null,
  percent: 0,
  manual: false,
  error: null
};
let updaterConfigured = false;
let updateChecking = false;
let startupUpdateTimer = null;
let periodicUpdateTimer = null;

const gotSingleInstanceLock = smokePath || updateSmokePath ? true : app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  registerAppEvents();
  app.whenReady().then(onReady);
}

function registerAppEvents() {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.on('activate', () => {
    if (!mainWindow && BrowserWindow.getAllWindows().length === 0) createWindow();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    clearTimers();
  });
}

function clearTimers() {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  if (probeTimer) {
    clearInterval(probeTimer);
    probeTimer = null;
  }
  if (startupUpdateTimer) {
    clearTimeout(startupUpdateTimer);
    startupUpdateTimer = null;
  }
  if (periodicUpdateTimer) {
    clearInterval(periodicUpdateTimer);
    periodicUpdateTimer = null;
  }
}

function onReady() {
  setupIpc();
  createWindow();
  if (app.isPackaged) startUpdater();
  armSmokeTimeout();
}

function iconPathForWindow() {
  const file = path.join(__dirname, '..', 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png');
  return fs.existsSync(file) ? file : undefined;
}

function createWindow() {
  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 960,
    minHeight: 660,
    show: false,
    backgroundColor: '#05090c',
    title: 'Le Studio — Poste de pilotage',
    icon: iconPathForWindow(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      webviewTag: false,
      devTools: !app.isPackaged
    }
  });

  mainWindow.setMenuBarVisibility(false);

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.show();
  });

  mainWindow.on('resize', updateSiteBounds);
  mainWindow.on('maximize', updateSiteBounds);
  mainWindow.on('unmaximize', updateSiteBounds);
  mainWindow.on('enter-full-screen', () => {
    updateSiteBounds();
    sendToShell('window:fullscreen', true);
  });
  mainWindow.on('leave-full-screen', () => {
    updateSiteBounds();
    sendToShell('window:fullscreen', false);
  });
  mainWindow.on('closed', () => {
    clearTimers();
    mainWindow = null;
    siteView = null;
  });

  const shellContents = mainWindow.webContents;
  attachShortcuts(shellContents);
  shellContents.on('will-navigate', (event) => event.preventDefault());
  shellContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  shellContents.on('did-finish-load', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    sendToShell('window:fullscreen', mainWindow.isFullScreen());
    sendToShell('site:state', currentSiteState());
    sendToShell('studio:update-state', updateState);
  });

  createSiteView();
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

function createSiteView() {
  siteView = new WebContentsView({
    webPreferences: {
      partition: 'persist:le-studio',
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      spellcheck: false,
      webSecurity: true,
      allowRunningInsecureContent: false
    }
  });

  siteView.setBackgroundColor('#080d11');
  siteView.setBounds({ x: 0, y: 0, width: 0, height: 0 });
  mainWindow.contentView.addChildView(siteView);

  const contents = siteView.webContents;
  const siteSession = contents.session;

  siteSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  siteSession.setPermissionCheckHandler(() => false);

  attachShortcuts(contents);

  contents.setWindowOpenHandler(({ url }) => {
    openExternalSafe(url);
    return { action: 'deny' };
  });

  contents.on('will-navigate', (event, url) => {
    if (!isAllowedSiteUrl(url)) {
      event.preventDefault();
      openExternalSafe(url);
    }
  });

  contents.on('will-redirect', (event, url) => {
    if (!isAllowedSiteUrl(url)) {
      event.preventDefault();
      openExternalSafe(url);
    }
  });

  contents.on('did-start-loading', () => {
    if (!siteLoading) {
      siteLoading = true;
      sendSiteState();
    }
  });

  contents.on('did-finish-load', () => {
    const url = contents.getURL();
    if (url === 'about:blank' || url === '') return;

    if (isAllowedSiteUrl(url)) {
      clearRetryTimer();
      probeFailures = 0;
      siteEverReady = true;
      setSiteState('online', false);
      if (smokePath && !updateSmokePath) runSiteSmokeTest();
    } else if (siteStatus !== 'offline') {
      goOffline();
    }
  });

  contents.on('did-fail-load', (_event, errorCode, _errorDescription, _validatedURL, isMainFrame) => {
    if (!isMainFrame) return;
    if (errorCode === -3) return; // navigation interrompue volontairement
    goOffline();
  });

  contents.on('did-stop-loading', () => {
    if (!siteLoading) return;

    if (siteStatus === 'online') {
      siteLoading = false;
      sendSiteState();
    } else if (siteStatus === 'connecting') {
      // Le chargement s'est terminé sans page valide.
      goOffline();
    } else if (siteStatus === 'offline') {
      siteLoading = false;
      sendSiteState();
      scheduleRetry();
    }
  });

  contents.on('render-process-gone', () => {
    goOffline();
  });

  setSiteState('connecting', true);
  contents.loadURL(SITE_URL).catch(() => {
    // did-fail-load prend le relais pour signaler le hors-ligne.
  });
}

function attachShortcuts(contents) {
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const key = input.key;

    if (key === 'F11') {
      event.preventDefault();
      toggleFullScreen();
      return;
    }

    if (key === 'Escape' && mainWindow && mainWindow.isFullScreen()) {
      event.preventDefault();
      mainWindow.setFullScreen(false);
      return;
    }

    if (key === 'F5' || (input.control && (key === 'r' || key === 'R'))) {
      event.preventDefault();
      refreshSite();
    }
  });
}

function toggleFullScreen() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const next = !mainWindow.isFullScreen();
  mainWindow.setFullScreen(next);
  sendToShell('window:fullscreen', next);
}

function currentSiteState() {
  return { status: siteStatus, loading: siteLoading };
}

function sendSiteState() {
  sendToShell('site:state', currentSiteState());
}

function setSiteState(status, loading) {
  siteStatus = status;
  siteLoading = loading;
  syncSiteVisibility();
  sendSiteState();
  updateProbeLoop();
  if (status === 'online') clearRetryTimer();
}

function goOffline() {
  if (siteStatus === 'offline' && !siteLoading) {
    syncSiteVisibility();
    scheduleRetry();
    return;
  }
  siteStatus = 'offline';
  siteLoading = false;
  syncSiteVisibility();
  sendSiteState();
  updateProbeLoop();
  scheduleRetry();
}

function syncSiteVisibility() {
  siteViewVisible = siteStatus === 'online';
  updateSiteBounds();
}

function updateSiteBounds() {
  if (!mainWindow || mainWindow.isDestroyed() || !siteView) return;
  const [width, height] = mainWindow.getContentSize();
  if (width <= 0 || height <= 0) return;

  if (!siteViewVisible) {
    siteView.setBounds({ x: 0, y: 0, width: 0, height: 0 });
    return;
  }

  const top = Math.max(0, Math.min(Math.round(chromeHeight), Math.max(0, height - 120)));
  siteView.setBounds({
    x: 0,
    y: top,
    width,
    height: Math.max(0, height - top)
  });
}

function refreshSite() {
  if (!siteView || siteView.webContents.isDestroyed()) return;
  clearRetryTimer();

  const contents = siteView.webContents;

  if (siteStatus === 'online') {
    siteLoading = true;
    sendSiteState();
    contents.reload();
    return;
  }

  // Hors ligne ou connexion initiale : on retente immédiatement la page d'accueil.
  siteLoading = true;
  sendSiteState();
  contents.loadURL(SITE_URL).catch(() => {
    // did-fail-load signale l'échec et programme la nouvelle tentative.
  });
}

function clearRetryTimer() {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function scheduleRetry() {
  if (isQuitting || retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (isQuitting || !siteView || siteStatus !== 'offline' || siteLoading) return;
    siteLoading = true;
    sendSiteState();
    siteView.webContents.loadURL(SITE_URL).catch(() => {
      // did-fail-load reprogramme la tentative suivante.
    });
  }, RETRY_DELAY_MS);
}

function updateProbeLoop() {
  if (siteStatus === 'online') {
    if (!probeTimer) {
      probeTimer = setInterval(probeSite, PROBE_INTERVAL_MS);
    }
  } else {
    if (probeTimer) {
      clearInterval(probeTimer);
      probeTimer = null;
    }
    probeFailures = 0;
  }
}

async function probeSite() {
  if (probeBusy || siteStatus !== 'online' || isQuitting) return;
  probeBusy = true;

  let ok = false;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);

  try {
    const response = await fetch(SITE_URL, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'Cache-Control': 'no-cache',
        Pragma: 'no-cache'
      }
    });
    ok = response.ok;
    try {
      await response.arrayBuffer();
    } catch (_error) {
      // Le corps de la réponse n'est pas nécessaire.
    }
  } catch (_error) {
    ok = false;
  } finally {
    clearTimeout(timeout);
    probeBusy = false;
  }

  if (isQuitting || siteStatus !== 'online') return;

  if (ok) {
    probeFailures = 0;
    return;
  }

  probeFailures += 1;
  if (probeFailures >= 2) {
    probeFailures = 0;
    goOffline();
  }
}

function isAllowedSiteUrl(rawUrl) {
  try {
    return new URL(rawUrl).origin === SITE_ORIGIN;
  } catch (_error) {
    return false;
  }
}

function openExternalSafe(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      shell.openExternal(parsed.toString()).catch(() => {});
    }
  } catch (_error) {
    // URL invalide : rien à ouvrir.
  }
}

function fromShell(event) {
  return Boolean(mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents);
}

function sendToShell(channel, payload) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const contents = mainWindow.webContents;
  if (contents.isDestroyed()) return;
  contents.send(channel, payload);
}

/* ------------------------------------------------------------------ */
/* Réglages                                                            */
/* ------------------------------------------------------------------ */

function autoLaunchAvailable() {
  return process.platform === 'win32' && app.isPackaged;
}

function getSettings() {
  let autoLaunch = false;
  if (process.platform === 'win32') {
    try {
      autoLaunch = Boolean(app.getLoginItemSettings({ path: process.execPath }).openAtLogin);
    } catch (_error) {
      autoLaunch = false;
    }
  }
  return {
    autoLaunch,
    autoLaunchAvailable: autoLaunchAvailable()
  };
}

/* ------------------------------------------------------------------ */
/* Mises à jour de l'application                                       */
/* ------------------------------------------------------------------ */

function cleanError(error) {
  const message = error && typeof error.message === 'string' ? error.message : String(error || 'Erreur inconnue');
  return message.split('\n')[0].slice(0, 300);
}

function setUpdateState(patch) {
  updateState = {
    ...updateState,
    ...patch
  };
  sendToShell('studio:update-state', updateState);
  maybeFinishUpdateSmoke();
}

function setupUpdater() {
  if (updaterConfigured) return;
  updaterConfigured = true;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.allowDowngrade = false;

  autoUpdater.on('checking-for-update', () => {
    if (updateState.status === 'downloaded' || updateState.status === 'downloading') return;
    setUpdateState({ status: 'checking', error: null });
  });

  autoUpdater.on('update-available', (info) => {
    updateChecking = false;
    setUpdateState({
      status: 'downloading',
      version: info && info.version ? info.version : null,
      percent: 0,
      error: null
    });
  });

  autoUpdater.on('download-progress', (progress) => {
    const percent = Math.max(0, Math.min(100, Math.round(Number(progress && progress.percent) || 0)));
    setUpdateState({ status: 'downloading', percent });
  });

  autoUpdater.on('update-not-available', () => {
    updateChecking = false;
    setUpdateState({
      status: 'not-available',
      version: app.getVersion(),
      percent: 0,
      error: null
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    updateChecking = false;
    setUpdateState({
      status: 'downloaded',
      version: info && info.version ? info.version : null,
      percent: 100,
      error: null
    });
  });

  autoUpdater.on('error', (error) => {
    updateChecking = false;
    setUpdateState({
      status: 'error',
      percent: 0,
      error: cleanError(error)
    });
  });
}

async function checkForUpdates(manual) {
  if (!app.isPackaged) {
    if (manual) {
      setUpdateState({
        status: 'unavailable',
        manual: true,
        error: null,
        version: app.getVersion()
      });
    }
    return updateState;
  }

  setupUpdater();

  if (updateState.status === 'downloaded' || updateState.status === 'downloading' || updateChecking) {
    return updateState;
  }

  updateChecking = true;
  const wasManual = Boolean(manual);
  setUpdateState({
    status: 'checking',
    manual: wasManual,
    version: null,
    percent: 0,
    error: null
  });

  try {
    await autoUpdater.checkForUpdates();
  } catch (error) {
    updateChecking = false;
    setUpdateState({
      status: 'error',
      manual: wasManual,
      percent: 0,
      error: cleanError(error)
    });
  }

  return updateState;
}

function startUpdater() {
  setupUpdater();

  const firstDelay = updateSmokePath ? 800 : UPDATE_FIRST_DELAY_MS;
  startupUpdateTimer = setTimeout(() => {
    startupUpdateTimer = null;
    checkForUpdates(false);
  }, firstDelay);

  periodicUpdateTimer = setInterval(() => {
    checkForUpdates(false);
  }, UPDATE_PERIOD_MS);
}

/* ------------------------------------------------------------------ */
/* Vérifications automatiques (--smoke-test, --smoke-update)           */
/* ------------------------------------------------------------------ */

function writeJsonFile(file, data) {
  try {
    const resolved = path.resolve(file);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.writeFileSync(resolved, JSON.stringify(data, null, 2), 'utf8');
  } catch (_error) {
    // Rien de plus à faire : le code de sortie signale l'échec.
  }
}

function armSmokeTimeout() {
  if (smokePath) {
    smokeTimer = setTimeout(() => {
      if (smokeDone) return;
      smokeDone = true;
      writeJsonFile(smokePath, {
        ok: false,
        error: 'timeout',
        status: siteStatus,
        loading: siteLoading,
        version: app.getVersion()
      });
      app.exit(4);
    }, SMOKE_TIMEOUT_MS);
  }

  if (updateSmokePath) {
    smokeTimer = setTimeout(() => {
      if (smokeDone) return;
      smokeDone = true;
      writeJsonFile(updateSmokePath, {
        ok: false,
        error: 'timeout',
        currentVersion: app.getVersion(),
        update: updateState
      });
      app.exit(4);
    }, SMOKE_UPDATE_TIMEOUT_MS);
  }
}

async function runSiteSmokeTest() {
  if (smokeDone || !siteView) return;
  smokeDone = true;
  if (smokeTimer) {
    clearTimeout(smokeTimer);
    smokeTimer = null;
  }

  try {
    const shellProbe = await mainWindow.webContents.executeJavaScript(
      `(async () => {
        const deadline = Date.now() + 5000;
        while (Date.now() < deadline) {
          const label = document.getElementById('status-label');
          if (label && label.textContent === 'En ligne') break;
          await new Promise((resolve) => setTimeout(resolve, 150));
        }
        try { await document.fonts.ready; } catch (error) {}
        const greeting = document.querySelector('.greeting');
        return {
          title: document.title,
          hasStudioBridge: Boolean(window.studio),
          greeting: greeting ? greeting.textContent : null,
          greetingFont: greeting ? getComputedStyle(greeting).fontFamily : null,
          instrumentLoaded: document.fonts.check('32px "Instrument Serif"'),
          familjenLoaded: document.fonts.check('14px "Familjen Grotesk"'),
          status: document.getElementById('status-label') ? document.getElementById('status-label').textContent : null,
          veilHidden: document.getElementById('loading-veil') ? document.getElementById('loading-veil').hidden : null
        };
      })()`,
      true
    );

    const probe = await siteView.webContents.executeJavaScript(
      `(async () => {
        const deadline = Date.now() + 10000;
        const ready = () => {
          const text = document.body ? document.body.innerText : '';
          return text.includes('La copie') && text.includes('Arbre cristallin v2') && document.querySelectorAll('.squelette').length === 0;
        };
        while (!ready() && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
        const text = document.body ? document.body.innerText : '';
        let apiOk = false;
        let total = null;
        let apiStatus = null;
        try {
          const response = await fetch('/api/productions', { cache: 'no-store' });
          apiOk = response.ok;
          apiStatus = response.status;
          const data = await response.json();
          total = data && data.stats ? data.stats.total : null;
        } catch (error) {}
        return {
          title: document.title,
          url: location.href,
          hasStudio: text.includes('Le Studio'),
          hasSeedCards: text.includes('La copie') && text.includes('Arbre cristallin v2'),
          hasDecision: text.includes('Valider') || text.includes('Rouvrir'),
          apiOk,
          apiStatus,
          total
        };
      })()`,
      true
    );

    const shellOk = Boolean(
      shellProbe &&
        shellProbe.title === 'Le Studio — Poste de pilotage' &&
        shellProbe.hasStudioBridge &&
        shellProbe.greeting === 'Bonjour, Boss' &&
        shellProbe.instrumentLoaded &&
        shellProbe.familjenLoaded &&
        shellProbe.status === 'En ligne' &&
        shellProbe.veilHidden === true
    );

    const siteOk = Boolean(
      probe &&
        isAllowedSiteUrl(probe.url) &&
        probe.hasStudio &&
        probe.hasSeedCards &&
        probe.apiOk &&
        typeof probe.total === 'number' &&
        probe.total >= 4
    );

    const ok = shellOk && siteOk;

    writeJsonFile(smokePath, {
      ok,
      shellOk,
      siteOk,
      version: app.getVersion(),
      testedAt: new Date().toISOString(),
      status: siteStatus,
      shell: shellProbe,
      site: probe
    });

    setTimeout(() => app.exit(ok ? 0 : 2), 250);
  } catch (error) {
    writeJsonFile(smokePath, {
      ok: false,
      version: app.getVersion(),
      error: cleanError(error)
    });
    setTimeout(() => app.exit(3), 250);
  }
}

function maybeFinishUpdateSmoke() {
  if (!updateSmokePath || smokeDone) return;

  if (updateState.status === 'downloaded') {
    smokeDone = true;
    if (smokeTimer) {
      clearTimeout(smokeTimer);
      smokeTimer = null;
    }
    writeJsonFile(updateSmokePath, {
      ok: true,
      phase: smokeUpdateInstallPath ? 'downloaded-for-install' : 'downloaded',
      currentVersion: app.getVersion(),
      availableVersion: updateState.version,
      status: updateState.status,
      testedAt: new Date().toISOString()
    });

    if (smokeUpdateInstallPath) {
      // Mode complet : l'application installe la mise à jour puis se relance.
      setTimeout(() => {
        isQuitting = true;
        try {
          autoUpdater.quitAndInstall(true, true);
        } catch (error) {
          isQuitting = false;
          writeJsonFile(updateSmokePath, {
            ok: false,
            phase: 'install',
            currentVersion: app.getVersion(),
            availableVersion: updateState.version,
            error: cleanError(error)
          });
          app.exit(3);
        }
      }, 600);
    } else {
      setTimeout(() => app.exit(0), 250);
    }
    return;
  }

  if (updateState.status === 'error') {
    smokeDone = true;
    if (smokeTimer) {
      clearTimeout(smokeTimer);
      smokeTimer = null;
    }
    writeJsonFile(updateSmokePath, {
      ok: false,
      currentVersion: app.getVersion(),
      status: updateState.status,
      error: updateState.error
    });
    setTimeout(() => app.exit(3), 250);
    return;
  }

  if (updateState.status === 'not-available') {
    smokeDone = true;
    if (smokeTimer) {
      clearTimeout(smokeTimer);
      smokeTimer = null;
    }
    writeJsonFile(updateSmokePath, {
      ok: false,
      error: 'not-available',
      currentVersion: app.getVersion(),
      status: updateState.status
    });
    setTimeout(() => app.exit(2), 250);
  }
}

/* ------------------------------------------------------------------ */
/* IPC                                                                 */
/* ------------------------------------------------------------------ */

function setupIpc() {
  ipcMain.on('layout:content-top', (event, top) => {
    if (!fromShell(event)) return;
    if (typeof top !== 'number' || !Number.isFinite(top)) return;
    chromeHeight = Math.max(0, Math.min(800, Math.round(top)));
    updateSiteBounds();
  });

  ipcMain.on('site:refresh', (event) => {
    if (fromShell(event)) refreshSite();
  });

  ipcMain.on('window:toggle-fullscreen', (event) => {
    if (fromShell(event)) toggleFullScreen();
  });

  ipcMain.handle('app:info', (event) => {
    if (!fromShell(event)) return null;
    return {
      name: APP_NAME,
      version: app.getVersion(),
      platform: process.platform,
      siteUrl: SITE_URL,
      packaged: app.isPackaged
    };
  });

  ipcMain.handle('settings:get', (event) => {
    if (!fromShell(event)) return null;
    return getSettings();
  });

  ipcMain.handle('settings:set-auto-launch', (event, enabled) => {
    if (!fromShell(event)) return null;
    if (!autoLaunchAvailable()) {
      return {
        ...getSettings(),
        error: 'Le démarrage automatique est disponible dans la version Windows installée.'
      };
    }

    try {
      app.setLoginItemSettings({
        openAtLogin: Boolean(enabled),
        path: process.execPath,
        args: []
      });
      return getSettings();
    } catch (error) {
      return {
        ...getSettings(),
        error: 'Impossible de modifier le démarrage automatique.'
      };
    }
  });

  ipcMain.handle('update:check', async (event) => {
    if (!fromShell(event)) return null;
    return checkForUpdates(true);
  });

  ipcMain.on('update:install', (event) => {
    if (!fromShell(event)) return;
    if (updateState.status !== 'downloaded') return;
    isQuitting = true;
    setImmediate(() => {
      try {
        autoUpdater.quitAndInstall(true, true);
      } catch (error) {
        isQuitting = false;
        setUpdateState({ status: 'error', error: cleanError(error) });
      }
    });
  });
}

// Exposé pour les tests unitaires éventuels (sans effet sur l'application).
module.exports = { isAllowedSiteUrl };
