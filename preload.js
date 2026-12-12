const { contextBridge, ipcRenderer } = require('electron');
const on = (channel) => (cb) => ipcRenderer.on(channel, (_e, data) => cb(data));
const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('overlay', {
  getConfig: call('config:get'),
  setConfig: call('config:set'),
  connect: call('connect'),
  getDisplays: call('displays:get'),
  setDisplay: call('displays:set'),
  setHotkey: call('hotkey:set'),
  profile: call('profile'),
  ready: call('ready'),
  quit: call('quit'),
  onChat: on('chat'),
  onRemove: on('remove'),
  onStatus: on('status'),
  onMode: on('mode')
});
