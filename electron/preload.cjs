const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cashly', {
  authStatus: () => ipcRenderer.invoke('auth:status'),
  authSetup: (payload) => ipcRenderer.invoke('auth:setup', payload),
  authLogin: (payload) => ipcRenderer.invoke('auth:login', payload),
  authRecover: (payload) => ipcRenderer.invoke('auth:recover', payload),
  authChangePassword: (payload) => ipcRenderer.invoke('auth:change-password', payload),
  loadState: () => ipcRenderer.invoke('state:load'),
  saveState: (state) => ipcRenderer.invoke('state:save', state),
  appInfo: () => ipcRenderer.invoke('app:info'),
  saveVoice: (buffer, ext) => ipcRenderer.invoke('voice:save', { buffer, ext }),
  importVoice: () => ipcRenderer.invoke('voice:import'),
  deleteVoice: (file) => ipcRenderer.invoke('voice:delete', file),
  missingVoices: (files) => ipcRenderer.invoke('voice:missing', files),
  exportReport: (html) => ipcRenderer.invoke('report:export', html),
  exportBackup: () => ipcRenderer.invoke('backup:export'),
  importBackup: () => ipcRenderer.invoke('backup:import'),
  minimize: () => ipcRenderer.invoke('win:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('win:toggle-maximize'),
  close: () => ipcRenderer.invoke('win:close'),
  isMaximized: () => ipcRenderer.invoke('win:is-maximized'),
});
