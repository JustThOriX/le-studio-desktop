(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const dom = {
    chrome: $('chrome'),
    updateBanner: $('update-banner'),
    updateBannerDetail: $('update-banner-detail'),
    updateLater: $('update-later'),
    updateRestart: $('update-restart'),
    updateDot: $('update-dot'),
    updateProgress: $('update-progress'),
    updateProgressBar: $('update-progress-bar'),
    clockTime: $('clock-time'),
    clockDate: $('clock-date'),
    status: $('status'),
    statusLabel: $('status-label'),
    refreshBtn: $('refresh-btn'),
    fullscreenBtn: $('fullscreen-btn'),
    iconExpand: $('icon-expand'),
    iconCompress: $('icon-compress'),
    settingsBtn: $('settings-btn'),
    settingsDrawer: $('settings-drawer'),
    settingsClose: $('settings-close'),
    autolaunchToggle: $('autolaunch-toggle'),
    autolaunchHint: $('autolaunch-hint'),
    appVersion: $('app-version'),
    updateStatus: $('update-status'),
    checkUpdatesBtn: $('check-updates-btn'),
    loadingVeil: $('loading-veil'),
    offlineVeil: $('offline-veil'),
    retryBtn: $('retry-btn')
  };

  const state = {
    info: null,
    settings: { autoLaunch: false, autoLaunchAvailable: false },
    site: { status: 'connecting', loading: true },
    update: null,
    settingsOpen: false,
    installRequested: false,
    dismissedUpdateVersion: null,
    lastChromeTop: -1
  };

  const timeFormatter = new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
  const dateFormatter = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long'
  });

  function formatVersion(version) {
    if (!version) return '';
    const text = String(version);
    return text.startsWith('v') ? text : `v${text}`;
  }

  function updateClock() {
    const now = new Date();
    dom.clockTime.textContent = timeFormatter.format(now);
    const dateText = dateFormatter.format(now);
    dom.clockDate.textContent = dateText.charAt(0).toUpperCase() + dateText.slice(1);
  }

  function reportChromeTop(force) {
    if (!window.studio) return;
    const top = Math.round(dom.chrome.getBoundingClientRect().height);
    if (force || top !== state.lastChromeTop) {
      state.lastChromeTop = top;
      window.studio.setContentTop(top);
    }
  }

  function renderSite() {
    const { status, loading } = state.site;

    const label = status === 'online' ? 'En ligne' : status === 'offline' ? 'Hors ligne' : 'Connexion…';
    dom.status.dataset.state = status;
    dom.statusLabel.textContent = label;

    dom.refreshBtn.classList.toggle('is-spinning', Boolean(loading));
    dom.refreshBtn.setAttribute('aria-busy', loading ? 'true' : 'false');

    dom.loadingVeil.hidden = status !== 'connecting';
    dom.offlineVeil.hidden = status !== 'offline';

    if (status === 'offline') {
      dom.retryBtn.disabled = Boolean(loading);
      dom.retryBtn.textContent = loading ? 'Nouvelle tentative…' : 'Réessayer maintenant';
    }
  }

  function updateSettingsText() {
    const update = state.update;
    const status = update ? update.status : 'idle';
    const appVersion = state.info ? formatVersion(state.info.version) : '';

    dom.appVersion.textContent = appVersion ? `Le Studio ${appVersion}` : 'Le Studio';

    let text = '';
    switch (status) {
      case 'checking':
        text = 'Recherche d’une nouvelle version…';
        break;
      case 'downloading':
        text = `Téléchargement de la version ${formatVersion(update.version)} — ${Math.round(update.percent || 0)} %`;
        break;
      case 'downloaded':
        text = `Version ${formatVersion(update.version)} prête. Elle s’installera au redémarrage.`;
        break;
      case 'not-available':
        text = `Application à jour (${appVersion || formatVersion(update.version)}).`;
        break;
      case 'unavailable':
        text = 'Vérification disponible dans l’application Windows installée.';
        break;
      case 'error':
        text = 'Vérification impossible pour le moment. Réessayez plus tard.';
        break;
      default:
        if (state.info && state.info.packaged === false) {
          text = 'Vérification disponible dans l’application Windows installée.';
        } else {
          text = 'Vérification au démarrage…';
        }
        break;
    }

    dom.updateStatus.textContent = text;

    const busy = status === 'checking' || status === 'downloading';
    const ready = status === 'downloaded';
    const unavailable = !state.info || state.info.packaged === false;

    dom.checkUpdatesBtn.disabled = busy || ready || unavailable;
    dom.checkUpdatesBtn.textContent = status === 'checking' ? 'Vérification…' : ready ? 'Mise à jour prête' : 'Vérifier les mises à jour';
  }

  function renderUpdate() {
    const update = state.update;
    const status = update ? update.status : 'idle';
    const downloaded = status === 'downloaded';
    const dismissed = downloaded && update.version && state.dismissedUpdateVersion === update.version;

    const wasBannerVisible = !dom.updateBanner.hidden;
    dom.updateBanner.hidden = !(downloaded && !dismissed);

    if (downloaded) {
      dom.updateBannerDetail.textContent = `La version ${formatVersion(update.version)} est prête. Elle s’installera au redémarrage.`;
      dom.updateRestart.disabled = state.installRequested;
      dom.updateRestart.textContent = state.installRequested ? 'Redémarrage…' : 'Redémarrer maintenant';
    }

    dom.updateDot.hidden = !(status === 'downloading' || (downloaded && dismissed));

    const downloading = status === 'downloading';
    dom.updateProgress.hidden = !downloading;
    if (downloading) {
      const percent = Math.max(0, Math.min(100, Math.round(update.percent || 0)));
      dom.updateProgressBar.style.width = `${percent}%`;
    }

    updateSettingsText();

    if (wasBannerVisible !== !dom.updateBanner.hidden) reportChromeTop(true);
  }

  function renderFullscreen(isFullscreen) {
    dom.fullscreenBtn.setAttribute('aria-pressed', String(isFullscreen));
    dom.fullscreenBtn.setAttribute('aria-label', isFullscreen ? 'Quitter le plein écran' : 'Passer en plein écran');
    dom.fullscreenBtn.title = isFullscreen ? 'Quitter le plein écran (F11)' : 'Plein écran (F11)';
    dom.fullscreenBtn.classList.toggle('is-active', isFullscreen);
    dom.iconExpand.hidden = isFullscreen;
    dom.iconCompress.hidden = !isFullscreen;
  }

  function applyInfo(info) {
    state.info = info || null;
    updateSettingsText();
  }

  function applySettings(settings) {
    if (!settings) return;
    state.settings = {
      autoLaunch: Boolean(settings.autoLaunch),
      autoLaunchAvailable: Boolean(settings.autoLaunchAvailable)
    };

    dom.autolaunchToggle.checked = state.settings.autoLaunch;
    dom.autolaunchToggle.disabled = !state.settings.autoLaunchAvailable;

    if (settings.error) {
      dom.autolaunchHint.textContent = settings.error;
    } else if (!state.settings.autoLaunchAvailable) {
      dom.autolaunchHint.textContent = 'Disponible uniquement dans l’application Windows installée.';
    } else if (state.settings.autoLaunch) {
      dom.autolaunchHint.textContent = 'Le Studio s’ouvre automatiquement à l’ouverture de Windows.';
    } else {
      dom.autolaunchHint.textContent = 'Désactivé par défaut. Vous pouvez changer d’avis à tout moment.';
    }
  }

  async function refreshSettings() {
    if (!window.studio) return;
    try {
      applySettings(await window.studio.getSettings());
    } catch (_error) {
      // On garde l'affichage courant.
    }
  }

  function setSettingsOpen(open) {
    state.settingsOpen = Boolean(open);
    dom.settingsDrawer.hidden = !state.settingsOpen;
    dom.settingsBtn.setAttribute('aria-expanded', String(state.settingsOpen));
    dom.settingsBtn.classList.toggle('is-active', state.settingsOpen);
    reportChromeTop(true);

    if (state.settingsOpen) {
      refreshSettings();
      dom.settingsDrawer.focus({ preventScroll: true });
    } else {
      dom.settingsBtn.focus({ preventScroll: true });
    }
  }

  function bindEvents() {
    dom.refreshBtn.addEventListener('click', () => {
      window.studio.refreshSite();
      dom.refreshBtn.classList.add('is-spinning');
    });

    dom.retryBtn.addEventListener('click', () => {
      window.studio.refreshSite();
    });

    dom.fullscreenBtn.addEventListener('click', () => {
      window.studio.toggleFullscreen();
    });

    dom.settingsBtn.addEventListener('click', () => {
      setSettingsOpen(!state.settingsOpen);
    });

    dom.settingsClose.addEventListener('click', () => {
      setSettingsOpen(false);
    });

    dom.autolaunchToggle.addEventListener('change', async () => {
      const wanted = dom.autolaunchToggle.checked;
      dom.autolaunchToggle.disabled = true;
      try {
        applySettings(await window.studio.setAutoLaunch(wanted));
      } catch (_error) {
        dom.autolaunchToggle.checked = !wanted;
        applySettings({ ...state.settings });
      }
      dom.autolaunchToggle.disabled = !state.settings.autoLaunchAvailable;
    });

    dom.checkUpdatesBtn.addEventListener('click', async () => {
      try {
        const result = await window.studio.checkForUpdates();
        if (result) {
          state.update = result;
          renderUpdate();
        }
      } catch (_error) {
        // L'état d'erreur est transmis par le processus principal.
      }
    });

    dom.updateRestart.addEventListener('click', () => {
      state.installRequested = true;
      dom.updateRestart.disabled = true;
      dom.updateRestart.textContent = 'Redémarrage…';
      window.studio.installUpdate();
    });

    dom.updateLater.addEventListener('click', () => {
      if (state.update && state.update.version) {
        state.dismissedUpdateVersion = state.update.version;
      }
      renderUpdate();
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && state.settingsOpen) {
        event.preventDefault();
        setSettingsOpen(false);
      }
    });
  }

  function init() {
    if (!window.studio) return;

    updateClock();
    setInterval(updateClock, 1000);

    bindEvents();
    renderSite();
    renderUpdate();
    renderFullscreen(false);
    reportChromeTop(true);

    // Les écouteurs sont posés avant les appels asynchrones pour ne manquer aucun état.
    window.studio.onSiteState((site) => {
      if (!site) return;
      state.site = { status: site.status || 'connecting', loading: Boolean(site.loading) };
      renderSite();
    });

    window.studio.onUpdateState((update) => {
      if (!update) return;
      state.update = update;
      renderUpdate();
    });

    window.studio.onFullscreen((flag) => {
      renderFullscreen(Boolean(flag));
    });

    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(() => reportChromeTop(false));
      observer.observe(dom.chrome);
    }
    window.addEventListener('resize', () => reportChromeTop(true));

    Promise.all([
      window.studio.getAppInfo().then(applyInfo).catch(() => {}),
      window.studio.getSettings().then(applySettings).catch(() => {})
    ]).then(() => {
      updateSettingsText();
      reportChromeTop(true);
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
