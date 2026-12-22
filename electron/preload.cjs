const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cashly', {
  loadState: () => ipcRenderer.invoke('state:load'),
  saveState: (state) => ipcRenderer.invoke('state:save', state),
  appInfo: () => ipcRenderer.invoke('app:info'),
  saveVoice: (buffer, ext) => ipcRenderer.invoke('voice:save', { buffer, ext }),
  importVoice: () => ipcRenderer.invoke('voice:import'),
  deleteVoice: (file) => ipcRenderer.invoke('voice:delete', file),
  missingVoices: (files) => ipcRenderer.invoke('voice:missing', files),
  exportBackup: () => ipcRenderer.invoke('backup:export'),
  importBackup: () => ipcRenderer.invoke('backup:import'),
  minimize: () => ipcRenderer.invoke('win:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('win:toggle-maximize'),
  close: () => ipcRenderer.invoke('win:close'),
  isMaximized: () => ipcRenderer.invoke('win:is-maximized'),
});
