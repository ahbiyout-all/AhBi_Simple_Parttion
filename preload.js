const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electron', {
  runPowerShell: (command) => ipcRenderer.invoke('run-powershell', command),
  saveFile: (data) => ipcRenderer.invoke('save-file', data),
  getPath: (name) => ipcRenderer.invoke('get-path', name),
  showOpenDialog: (options) => ipcRenderer.invoke('show-open-dialog', options),
  showSaveDialog: (options) => ipcRenderer.invoke('show-save-dialog', options),
  executeSystemAction: (action, payload) => ipcRenderer.invoke('execute-system-action', { action, payload }),
  runCppSidecar: (action, payload) => ipcRenderer.invoke('run-cpp-sidecar', { action, payload }),
  getRuntimeEnv: () => ipcRenderer.invoke('get-runtime-env'),
  runDiskpartScript: (commands, options) => ipcRenderer.invoke('run-diskpart-script', { commands, options }),
  checkIsAdmin: () => ipcRenderer.invoke('check-is-admin'),
  restartAsAdmin: () => ipcRenderer.invoke('restart-as-admin'),
  quitApp: () => ipcRenderer.send('app-quit'),
  cleanupAndQuit: (baseDir) => ipcRenderer.send('cleanup-and-quit', baseDir),
  minimizeApp: () => ipcRenderer.send('app-minimize'),
  maximizeApp: () => ipcRenderer.send('app-toggle-maximize'),
  getNativeDiskInfo: () => ipcRenderer.invoke('get-native-disk-info'),
  runCmd: (cmd) => ipcRenderer.invoke('run-cmd', cmd),
  checkGithubUpdate: (currentVersion) => ipcRenderer.invoke('check-github-update', currentVersion),
  downloadAndRunUpdate: (payload) => ipcRenderer.invoke('download-and-run-update', payload),
  openExternalUrl: (url) => ipcRenderer.invoke('open-external-url', url),
  onUpdateProgress: (cb) => {
    const handler = (_event, progress) => cb(progress);
    ipcRenderer.on('update-download-progress', handler);
    return () => ipcRenderer.removeListener('update-download-progress', handler);
  },
  platform: process.platform
});
