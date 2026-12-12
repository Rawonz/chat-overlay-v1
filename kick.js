/**
 * Kick bağlantı katmanı. Overlay'in geri kalanı sadece buradaki iki fonksiyonu bilir:
 *   resolveChannel(slug)  -> { chatroomId, channelId }
 *   connectKick(opts)     -> disconnect fonksiyonu
 *
 * UYARI: Kick'in chat websocket'i ve kick.com/api/v2 resmi/belgelenmiş API değil.
 * Haber verilmeden değişebilir. Bir şey bozulursa sadece bu dosyayı düzeltmen yeter.
 * Mesaj alanları hata ayıklama için DEBUG_RAW=1 ile konsola yazdırılır.
 */

const DEBUG_RAW = process.env.DEBUG_RAW === '1';

const { net, BrowserWindow } = require('electron');
const fs = require('fs');
const WebSocket = require('ws');   // Electron'un Node'unda hazır WebSocket yok

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function extractIds(data) {
  const chatroomId = data?.chatroom?.id;
  const channelId = data?.id;
  if (!chatroomId || !channelId) throw new Error('Kanal bulunamadı.');
  return { chatroomId, channelId, userId: data?.user_id ?? data?.user?.id ?? null };
}

// 1. yol: Chromium ağ katmanı (sistem proxy'sini ve tarayıcı TLS'ini kullanır)
async function viaNet(url) {
  const res = await net.fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// 2. yol: gizli tarayıcı penceresi (Cloudflare kontrolünü geçebilir)
async function viaHiddenWindow(url) {
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  try {
    await w.loadURL(url);
    for (let i = 0; i < 4; i++) {
      const text = await w.webContents.executeJavaScript('document.body ? document.body.innerText : ""');
      try { return JSON.parse(text); } catch { await sleep(2000); }  // doğrulama sayfası bekleniyor olabilir
    }
    throw new Error('Kick JSON yerine doğrulama sayfası döndürdü');
  } finally {
    w.destroy();
  }
}

async function resolveChannel(slug) {
  const url = `https://kick.com/api/v2/channels/${encodeURIComponent(slug)}`;
  const errors = [];
  for (const [name, fn] of [['net', viaNet], ['pencere', viaHiddenWindow]]) {
    try {
      return extractIds(await fn(url));
    } catch (e) {
      errors.push(`${name}: ${e.message}${e.cause?.code ? ' (' + e.cause.code + ')' : ''}`);
    }
  }
  throw new Error(`Kanal bilgisi alınamadı. ${errors.join(' | ')}`);
}

// Kick'in farklı sürümlerdeki mesaj şeklini tek formata çevirir.
function normalize(ev) {
  const e = ev?.data ?? ev;
  const sender = e.sender ?? e.user ?? {};
  const identity = sender.identity ?? {};
  const text = e.content ?? e.text ?? e.message;
  if (typeof text !== 'string') return null;
  return {
    id: String(e.id ?? e.message_id ?? Math.random()),
    userId: sender.id != null ? String(sender.id) : null,
    login: String(sender.username ?? sender.slug ?? e.username ?? '').toLowerCase(),
    username: sender.username ?? sender.slug ?? e.username ?? 'anonim',
    color: identity.color ?? sender.color ?? null,
    badges: (identity.badges ?? e.badges ?? []).map((b) => b.type ?? b.name ?? b).filter(Boolean),
    text
  };
}

// Silme/ban ve abonelik/hediye olayları
function handleEvent(event, { onMessage, onRemove }) {
  const alert = (username, kind, data, text = '') => onMessage({
    id: String(Math.random()), username: username || 'anonim', login: String(username || '').toLowerCase(),
    color: null, badges: [], text, event: kind, data
  });
  switch (event?.type) {
    case 'chat_message': { const m = normalize(event); if (m) onMessage(m); break; }
    case 'message_deleted': if (event.message_id) onRemove?.({ id: String(event.message_id) }); break;
    case 'user_banned': if (event.user?.username) onRemove?.({ user: event.user.username.toLowerCase() }); break;
    case 'chatroom_cleared': onRemove?.({ all: true }); break;
    case 'subscription': alert(event.username, 'sub', { months: event.months }); break;
    case 'gifted_subscriptions': alert(event.gifter, 'subgift', { count: event.recipients?.length || 1 }); break;
    case 'host': alert(event.host_username, 'raid', { viewers: event.viewers ?? 0 }); break;
    case 'kicks_gifted': alert(event.sender?.username, 'gift', { gift: `${event.gift?.name ?? 'Kicks'} (${event.gift?.amount ?? 0} Kicks)`, count: 1 }, event.message || ''); break;
  }
}

const KICK_JS_VERSION = 'v3';

// Hangi adımda patladığı mesajda görünsün
async function step(name, fn) {
  try { return await fn(); }
  catch (e) {
    const code = e?.cause?.code || e?.cause?.message;
    throw new Error(`[${KICK_JS_VERSION}] ${name}: ${e.message}${code ? ' (' + code + ')' : ''}`);
  }
}

async function connectKick({ chatroomId, channelId, onMessage, onStatus, onRemove }) {
  const kick = await step('SDK yükleme', () => import('kicksdk-js'));
  // Node/Electron'da .wasm dosyası fetch ile çekilemez ("fetch failed"), baytlarını elle veriyoruz.
  await step('wasm yükleme', async () => {
    const wasmPath = require.resolve('kicksdk-js/kicksdk_bg.wasm');
    await kick.init(fs.readFileSync(wasmPath));
  });

  const chat = await step('chat bağlantısı', async () => kick.connectChat({
    chatroomId: Number(chatroomId),
    channelId: Number(channelId),
    WebSocket,
    onEvent: ({ event }) => {
      if (DEBUG_RAW) console.log('[kick raw]', JSON.stringify(event));
      handleEvent(event, { onMessage, onRemove });
    },
    onError: (e) => {
      console.error('[kick]', e);
      onStatus?.({ state: 'error', text: `[${KICK_JS_VERSION}] bağlantı hatası: ${e?.message || e}` });
    },
    onState: (s) => {
      if (DEBUG_RAW) console.log('[kick state]', s);
    }
  }));

  onStatus?.({ state: 'connected', text: `Bağlandı [${KICK_JS_VERSION}]` });
  return () => { try { chat?.close?.(); } catch {} };
}

module.exports = { resolveChannel, connectKick, handleEvent };
