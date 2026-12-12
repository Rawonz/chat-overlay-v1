const { app, BrowserWindow, globalShortcut, ipcMain, Tray, Menu, nativeImage, screen, net } = require('electron');
const path = require('path');
const fs = require('fs');
const { resolveChannel, connectKick } = require('./kick');
const { connectTwitch } = require('./twitch');
const { connectYouTube } = require('./youtube');
const { connectTikTok } = require('./tiktok');
const { createEmoteStore } = require('./emotes');
const { createObsServer } = require('./obs');
const { updateRepo } = require('./package.json');

const PLATFORMS = ['kick', 'twitch', 'youtube', 'tiktok'];

const DEFAULTS = {
  channels: { kick: '', twitch: '', youtube: '', tiktok: '' },
  theme: 'classic',
  language: 'tr',
  thirdPartyEmotes: true,
  showEvents: true,
  tts: 'off',
  ttsRate: 1,
  obsEnabled: false,
  obsPort: 4747,
  hotkeys: { edit: 'Ctrl+Shift+L', toggle: 'Ctrl+Shift+K' },
  profiles: {},
  blockedWords: '',
  blockedUsers: '',
  highlightWords: '',
  hideFromCapture: true,
  chatroomId: '',
  channelId: '',
  fontSize: 18,
  opacity: 0.92,
  fadeSeconds: 12,   // 0 = mesajlar hiç kaybolmaz
  maxMessages: 8,
  hideCommands: true,
  hideBots: true,
  openAtLogin: false,
  bots: ['botrix', 'kickbot', 'nightbot', 'babblechat', 'streamelements', 'streamlabs', 'moobot', 'fossabot', 'wizebot'],
  bounds: { x: 20, y: 200, width: 380, height: 420 }
};

let win = null;
let config = { ...DEFAULTS };
let editMode = false;
let visible = true;
const connections = {};   // platform -> { disconnect, gen }
let generation = 0;
let tray = null;
const emotes = createEmoteStore(async (url) => {
  const res = await net.fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
});
const obs = createObsServer(() => config, (e) => send('status', { platform: 'app', state: 'error', text: `OBS sunucusu açılamadı: ${e.message}` }));

// Overlay'e ve açıksa OBS sayfasına gönder
function publish(type, data) { send(type, data); obs.broadcast(type, data); }

const STYLE_KEYS = ['theme', 'fontSize', 'opacity', 'fadeSeconds', 'maxMessages', 'bounds'];

// Uygulamanın tek kopyası çalışsın
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

const configPath = () => path.join(app.getPath('userData'), 'config.json');

function loadConfig() {
  try {
    config = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(configPath(), 'utf8')) };
  } catch { /* ilk açılış */ }
  // Eski sürümün tek platformlu ayarını yeni biçime taşı
  const channels = { ...DEFAULTS.channels, ...config.channels };
  if (config.channel && PLATFORMS.includes(config.platform)) channels[config.platform] ||= config.channel;
  if (config.chatroomId && config.platform === 'kick') config.kickIdsFor ||= config.channel;
  config.channels = channels;
  config.hotkeys = { ...DEFAULTS.hotkeys, ...config.hotkeys };
  config.profiles = { ...config.profiles };
  delete config.channel;
  delete config.platform;
}
function saveConfig() {
  try { fs.writeFileSync(configPath(), JSON.stringify(config, null, 2)); } catch (e) { console.error(e); }
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function applyMode() {
  // Kilitli modda tüm tıklamalar oyuna geçer. Düzenleme modunda pencere tıklanabilir.
  win.setIgnoreMouseEvents(!editMode);
  win.setFocusable(editMode);
  if (editMode) win.focus();
  send('mode', { editMode });
}

// Kayıtlı konum artık olmayan bir monitördeyse pencereyi görünür alana al
function onScreen(bounds) {
  const area = screen.getDisplayMatching(bounds).workArea;
  const width = Math.min(bounds.width, area.width), height = Math.min(bounds.height, area.height);
  return {
    width, height,
    x: Math.min(Math.max(bounds.x, area.x), area.x + area.width - width),
    y: Math.min(Math.max(bounds.y, area.y), area.y + area.height - height)
  };
}

function createWindow() {
  config.bounds = onScreen(config.bounds);
  win = new BrowserWindow({
    ...config.bounds,
    transparent: true,
    frame: false,
    resizable: false,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      autoplayPolicy: 'no-user-gesture-required'
    }
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setContentProtection(config.hideFromCapture);
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('moved', () => { config.bounds = win.getBounds(); saveConfig(); });
}

function toggleVisible() {
  visible = !visible;
  visible ? win.showInactive() : win.hide();
}

function toggleEdit() {
  editMode = !editMode;
  if (!visible) { visible = true; win.showInactive(); }
  applyMode();
}

function trayMenu() {
  const en = config.language === 'en';
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: `${en ? 'Settings / move' : 'Ayarlar / taşı'} (${config.hotkeys.edit})`, click: toggleEdit },
    { label: `${en ? 'Show / hide' : 'Göster / gizle'} (${config.hotkeys.toggle})`, click: toggleVisible },
    { type: 'separator' },
    { label: en ? 'Quit' : 'Çıkış', click: () => app.quit() }
  ]));
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, 'build', 'tray.png'));
  tray = new Tray(icon.resize({ width: 16, height: 16 }));
  tray.setToolTip('Chat Overlay');
  trayMenu();
  tray.on('click', toggleEdit);
}

function registerHotkeys() {
  globalShortcut.unregisterAll();
  let ok = true;
  for (const [name, action] of [['edit', toggleEdit], ['toggle', toggleVisible]]) {
    try { ok = globalShortcut.register(config.hotkeys[name], action) && ok; } catch { ok = false; }
  }
  return ok;
}

// "https://twitch.tv/shroud" ya da "@shroud" yazılsa da sadece kanal adını alır
function cleanName(input) {
  return String(input || '').trim()
    .replace(/^https?:\/\/(www\.)?(kick\.com|twitch\.tv)\//i, '')
    .split(/[/?#]/)[0]
    .replace(/^@/, '');
}

function disconnectPlatform(platform) {
  const old = connections[platform];
  delete connections[platform];
  try { old?.disconnect?.(); } catch {}
  emotes.forget(platform);
  publish('remove', { platform, all: true });
}

async function connect(platform, input) {
  if (!PLATFORMS.includes(platform)) return;
  disconnectPlatform(platform);
  // YouTube video ID'leri büyük/küçük harfe duyarlı, onları küçültme
  const slug = platform === 'youtube' ? String(input || '').trim() : cleanName(input).toLowerCase();
  config.channels[platform] = slug;
  saveConfig();
  if (!slug) { send('status', { platform, state: 'off', text: '' }); return; }

  const conn = { gen: ++generation, disconnect: null };
  connections[platform] = conn;
  // Bu bağlantı kapatıldıysa ya da yenisi açıldıysa eskisinden gelenleri yok say
  const alive = () => connections[platform] === conn;
  const hooks = {
    onMessage: (msg) => alive() && publish('chat', {
      ...msg, platform, text: config.thirdPartyEmotes ? emotes.apply(platform, msg.text) : msg.text
    }),
    // Kanal kimliği öğrenilince kanala özel emote'ları yükle
    onRoom: (room) => { if (alive() && config.thirdPartyEmotes) emotes.loadChannel(platform, room).catch(console.error); },
    onStatus: (s) => alive() && send('status', { ...s, platform }),
    onRemove: (r) => alive() && publish('remove', { ...r, platform })
  };
  hooks.onStatus({ state: 'connecting', text: `${slug} bağlanıyo…` });
  try {
    let stop;
    if (config.thirdPartyEmotes) emotes.loadGlobal().catch(console.error);
    if (platform === 'kick') {
      // Kick'in kanal API'si bazen engelleyebilir. Elle girilen ID'ler varsa onları kullan.
      let { chatroomId, channelId, kickUserId: userId } = config;
      if (!(chatroomId && channelId && (!config.kickIdsFor || config.kickIdsFor === slug))) {
        ({ chatroomId, channelId, userId } = await resolveChannel(slug));
        if (!alive()) return;
        Object.assign(config, { chatroomId, channelId, kickUserId: userId });
      }
      config.kickIdsFor = slug;
      saveConfig();
      hooks.onRoom({ id: userId, login: slug });
      stop = await connectKick({ chatroomId, channelId, ...hooks });
    } else if (platform === 'twitch') {
      stop = connectTwitch({ channel: slug, ...hooks });
    } else if (platform === 'tiktok') {
      stop = connectTikTok({ channel: slug, ...hooks });
    } else {
      stop = connectYouTube({ target: slug, ...hooks });
    }
    if (alive()) conn.disconnect = stop; else stop?.();
  } catch (err) {
    console.error(err);
    hooks.onStatus({ state: 'error', text: `bağlanamadı: ${err.message}` });
  }
}

ipcMain.handle('config:get', () => config);

function applyConfig(patch) {
  if ('width' in patch || 'height' in patch) {
    const b = win.getBounds();
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(v)));
    patch.bounds = { ...b, width: clamp(patch.width ?? b.width, 240, 900), height: clamp(patch.height ?? b.height, 160, 1000) };
    delete patch.width; delete patch.height;
  }
  const before = config;
  config = { ...config, ...patch };
  if ('openAtLogin' in patch && app.isPackaged) app.setLoginItemSettings({ openAtLogin: !!patch.openAtLogin });
  if ('hideFromCapture' in patch) win.setContentProtection(!!patch.hideFromCapture);
  if (patch.bounds) win.setBounds(patch.bounds);
  if ('language' in patch) trayMenu();
  if ('obsEnabled' in patch && patch.obsEnabled !== before.obsEnabled) patch.obsEnabled ? obs.start(config.obsPort) : obs.stop();
  if (patch.thirdPartyEmotes && !before.thirdPartyEmotes) emotes.loadGlobal().catch(console.error);
  obs.sendConfig();
  saveConfig();
  return config;
}

const SETTABLE = ['theme', 'language', 'thirdPartyEmotes', 'showEvents', 'tts', 'ttsRate', 'obsEnabled', 'fontSize', 'opacity',
  'fadeSeconds', 'maxMessages', 'width', 'height', 'hideCommands', 'hideBots', 'blockedWords', 'blockedUsers', 'highlightWords',
  'hideFromCapture', 'openAtLogin'];
ipcMain.handle('config:set', (_e, patch) => applyConfig(Object.fromEntries(Object.entries(patch).filter(([k]) => SETTABLE.includes(k)))));

ipcMain.handle('displays:get', () => {
  const current = screen.getDisplayMatching(win.getBounds()).id;
  return screen.getAllDisplays().map((d, i) => ({ id: d.id, current: d.id === current, label: `${i + 1} · ${d.size.width}×${d.size.height}` }));
});
ipcMain.handle('displays:set', (_e, id) => {
  const d = screen.getAllDisplays().find((x) => x.id === id);
  if (!d) return;
  const { height } = win.getBounds();
  applyConfig({ bounds: onScreen({ ...win.getBounds(), x: d.workArea.x + 20, y: d.workArea.y + d.workArea.height - height - 20 }) });
});

ipcMain.handle('hotkey:set', (_e, name, keys) => {
  if (!['edit', 'toggle'].includes(name)) return config;
  const old = config.hotkeys;
  config.hotkeys = { ...old, [name]: keys };
  if (config.hotkeys.edit === config.hotkeys.toggle || !registerHotkeys()) {
    config.hotkeys = old;
    registerHotkeys();
    send('status', { platform: 'app', state: 'error', text: `${keys}: kısayol kullanılamıyor` });
  } else {
    send('status', { platform: 'app', state: 'off', text: '' });
  }
  trayMenu();
  saveConfig();
  return config;
});

ipcMain.handle('profile', (_e, action, name) => {
  name = String(name).trim().slice(0, 40);
  if (!name || name === '__proto__') return config;
  if (action === 'save') config.profiles = { ...config.profiles, [name]: Object.fromEntries(STYLE_KEYS.map((k) => [k, config[k]])) };
  if (action === 'delete') { const { [name]: _gone, ...rest } = config.profiles; config.profiles = rest; }
  if (action === 'load' && Object.hasOwn(config.profiles, name)) {
    const p = config.profiles[name];
    return applyConfig({ ...p, bounds: onScreen(p.bounds) });
  }
  saveConfig();
  return config;
});

// Arayüz dinlemeye hazır olunca bağlan (erken gelen durum mesajları kaybolmasın)
let started = false;
ipcMain.handle('ready', () => {
  const saved = PLATFORMS.filter((p) => config.channels[p]);
  if (!saved.length) editMode = true;   // ilk açılışta ayarlar görünsün
  applyMode();
  if (started) return;
  started = true;
  if (config.obsEnabled) obs.start(config.obsPort);
  for (const p of saved) connect(p, config.channels[p]);
});

function checkUpdates() {
  const [owner, repo] = String(updateRepo || '').split('/');
  if (!app.isPackaged || !owner || !repo || process.env.PORTABLE_EXECUTABLE_FILE) return;
  const { autoUpdater } = require('electron-updater');
  autoUpdater.setFeedURL({ provider: 'github', owner, repo });
  autoUpdater.checkForUpdatesAndNotify().catch((e) => console.error('[güncelleme]', e.message));
}

ipcMain.handle('connect', async (_e, channels) => {
  // Kanalı değişen Kick için eski ID'leri temizle
  const kick = cleanName(channels?.kick).toLowerCase();
  if (config.kickIdsFor && kick !== config.kickIdsFor) {
    config.chatroomId = ''; config.channelId = ''; config.kickUserId = ''; config.kickIdsFor = '';
  }
  await Promise.all(PLATFORMS.map((p) => connect(p, channels?.[p])));
  return config;
});

ipcMain.handle('quit', () => app.quit());

app.whenReady().then(() => {
  if (!gotLock) return;
  loadConfig();
  createWindow();
  createTray();
  if (!registerHotkeys()) console.warn('kısayol kaydedilemedi');
  checkUpdates();
});

app.on('will-quit', () => { globalShortcut.unregisterAll(); obs.stop(); });
app.on('window-all-closed', () => app.quit());
