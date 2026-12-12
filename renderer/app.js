const $ = (id) => document.getElementById(id);
const chatEl = $('chat');
const statusEl = $('status');
const panel = $('panel');
const { NAMES, build, fadeOut } = window.render;

const RANGES = ['fontSize', 'opacity', 'fadeSeconds', 'maxMessages', 'width', 'height', 'ttsRate'];
const CHECKS = ['thirdPartyEmotes', 'showEvents', 'hideCommands', 'hideBots', 'obsEnabled', 'hideFromCapture', 'openAtLogin'];
const TEXTS = ['blockedWords', 'blockedUsers', 'highlightWords'];
const SELECTS = ['theme', 'tts', 'language'];
const SCALE = { opacity: 100, ttsRate: 100 };

let cfg = null;
let editMode = false;
let speaking = 0;
const statuses = {};

const save = async (patch) => { cfg = await window.overlay.setConfig(patch); applyStyle(); };

function applyStyle() {
  document.body.dataset.theme = cfg.theme;
  document.documentElement.style.setProperty('--fs', cfg.fontSize + 'px');
  chatEl.style.opacity = cfg.opacity;
}

function showStatus() {
  statusEl.textContent = Object.entries(statuses).filter(([, t]) => t)
    .map(([p, t]) => `${NAMES[p] ? NAMES[p] + ': ' : ''}${window.i18n.status(t, cfg.language)}`).join('\n');
}

// Ayarlardaki değerleri panele yazar (açılışta ve profil yüklenince)
function syncUI() {
  window.i18n.apply(cfg.language);
  applyStyle();
  const values = { ...cfg, width: cfg.bounds.width, height: cfg.bounds.height };
  for (const key of RANGES) {
    const input = $(key);
    input.value = values[key] * (SCALE[key] || 1);
    input.parentElement.querySelector('output').textContent = input.value;
  }
  for (const key of CHECKS) $(key).checked = cfg[key];
  for (const key of [...TEXTS, ...SELECTS]) $(key).value = cfg[key];
  for (const p of Object.keys(NAMES)) $('ch-' + p).value = cfg.channels[p] || '';
  $('hkEdit').value = cfg.hotkeys.edit;
  $('hkToggle').value = cfg.hotkeys.toggle;
  $('obsUrl').textContent = `http://127.0.0.1:${cfg.obsPort}/`;
  $('profileList').replaceChildren(...Object.keys(cfg.profiles).map((n) => new Option(n, n)));
}

function speak(msg, el) {
  const mode = cfg.tts;
  if (mode === 'off' || !window.speechSynthesis) return;
  if (mode === 'highlight' && !el.classList.contains('mention')) return;
  if (mode === 'events' && !msg.event) return;
  if (speaking >= 3) return;           // yoğun chat'te okuma kuyruğu birikmesin
  const text = [msg.username, window.render.describe(msg, cfg.language), window.filter.plain(msg.text || '')]
    .filter(Boolean).join(', ').slice(0, 200);
  const u = new SpeechSynthesisUtterance(text);
  u.lang = cfg.language === 'en' ? 'en-US' : 'tr-TR';
  u.rate = cfg.ttsRate;
  speaking++;
  u.onend = u.onerror = () => { speaking = Math.max(0, speaking - 1); };
  window.speechSynthesis.speak(u);
}

// Düzenleme modunda süresi dolanlar işaretlenir, kilitlenince silinir
function expire(el) {
  if (editMode) el.dataset.expired = '1';
  else fadeOut(el);
}

function addMessage(msg) {
  if (window.filter.shouldHide(msg, cfg)) return;
  const el = build(msg, cfg);
  chatEl.append(el);
  while (chatEl.children.length > cfg.maxMessages) chatEl.firstElementChild.remove();
  if (cfg.fadeSeconds > 0) setTimeout(() => expire(el), cfg.fadeSeconds * 1000);
  speak(msg, el);
}

function removeMessages(r) {
  for (const el of [...chatEl.children]) if (window.filter.matchesRemoval(el.data, r)) el.remove();
}

// "Ctrl+Shift+L" biçiminde kısayol yakalar
function captureHotkey(input, name) {
  input.readOnly = true;
  input.addEventListener('keydown', async (e) => {
    if (e.key === 'Tab') return;
    e.preventDefault();
    const key = /^Key([A-Z])$/.exec(e.code)?.[1] ?? /^Digit(\d)$/.exec(e.code)?.[1] ?? (/^F([1-9]|1\d|2[0-4])$/.test(e.key) ? e.key : null);
    const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean);
    if (!key || (!mods.length && !/^F\d/.test(key))) return;
    cfg = await window.overlay.setHotkey(name, [...mods, key].join('+'));
    input.value = cfg.hotkeys[name];
  });
}

function setupResize() {
  const handle = $('resize');
  let start = null;
  handle.addEventListener('pointerdown', (e) => {
    start = { x: e.screenX, y: e.screenY, w: window.innerWidth, h: window.innerHeight };
    handle.setPointerCapture(e.pointerId);
  });
  handle.addEventListener('pointermove', (e) => {
    if (start) save({ width: Math.round(start.w + e.screenX - start.x), height: Math.round(start.h + e.screenY - start.y) });
  });
  handle.addEventListener('pointerup', () => { start = null; syncUI(); });
}

async function init() {
  cfg = await window.overlay.getConfig();
  syncUI();

  for (const key of RANGES) $(key).addEventListener('input', (e) => {
    e.target.parentElement.querySelector('output').textContent = e.target.value;
    save({ [key]: Number(e.target.value) / (SCALE[key] || 1) });
  });
  for (const key of CHECKS) $(key).addEventListener('change', (e) => save({ [key]: e.target.checked }));
  for (const key of TEXTS) $(key).addEventListener('input', (e) => save({ [key]: e.target.value }));
  for (const key of SELECTS) $(key).addEventListener('change', async (e) => {
    await save({ [key]: e.target.value });
    if (key === 'language') { syncUI(); showStatus(); }
    if (key === 'tts') window.speechSynthesis?.cancel();
  });

  const displays = await window.overlay.getDisplays();
  $('monitor').replaceChildren(...displays.map((d) => new Option(d.label, d.id)));
  $('monitor').value = displays.find((d) => d.current)?.id;
  $('monitor').addEventListener('change', (e) => window.overlay.setDisplay(Number(e.target.value)));

  const connect = async () => {
    cfg = await window.overlay.connect(Object.fromEntries(Object.keys(NAMES).map((p) => [p, $('ch-' + p).value])));
  };
  $('connectBtn').addEventListener('click', connect);
  for (const p of Object.keys(NAMES)) $('ch-' + p).addEventListener('keydown', (e) => e.key === 'Enter' && connect());

  const profile = (action) => async () => {
    const name = (action === 'save' && $('profileName').value.trim()) || $('profileList').value;
    if (!name) return;
    cfg = await window.overlay.profile(action, name);
    syncUI();
    $('profileList').value = name;
  };
  $('profileSave').addEventListener('click', profile('save'));
  $('profileLoad').addEventListener('click', profile('load'));
  $('profileDelete').addEventListener('click', profile('delete'));

  captureHotkey($('hkEdit'), 'edit');
  captureHotkey($('hkToggle'), 'toggle');
  setupResize();
  $('quitBtn').addEventListener('click', () => window.overlay.quit());

  window.overlay.onChat(addMessage);
  window.overlay.onRemove(removeMessages);
  window.overlay.onStatus((s) => {
    statuses[s.platform] = s.state === 'connected' || s.state === 'off' ? '' : s.text;
    showStatus();
  });
  window.overlay.onMode(({ editMode: on }) => {
    editMode = on;
    panel.hidden = !on;
    $('resize').hidden = !on;
    if (!on) chatEl.querySelectorAll('[data-expired]').forEach(fadeOut);
    if (on && !Object.values(cfg.channels).some(Boolean)) statusEl.textContent = window.i18n.t('first', cfg.language);
  });
  window.overlay.ready();
}

init();
