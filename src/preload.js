'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('studio', {
  setContentTop: (top) => {
    ipcRenderer.send('layout:content-top', typeof top === 'number' ? top : 0);
  },
  refreshSite: () => ipcRenderer.send('site:refresh'),
  toggleFullscreen: () => ipcRenderer.send('window:toggle-fullscreen'),
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setAutoLaunch: (enabled) => ipcRenderer.invoke('settings:set-auto-launch', Boolean(enabled)),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.send('update:install'),
  onSiteState: (callback) => subscribe('site:state', callback),
  onUpdateState: (callback) => subscribe('studio:update-state', callback),
  onFullscreen: (callback) => subscribe('window:fullscreen', callback)
});
