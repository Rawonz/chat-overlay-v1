/**
 * Twitch bağlantı katmanı. Giriş yapmadan, anonim (justinfan) olarak chat IRC'sine bağlanır.
 * Token ya da API anahtarı gerekmez. Sadece okur, mesaj gönderemez.
 *
 *   connectTwitch({ channel, onMessage, onStatus }) -> disconnect fonksiyonu
 */

const TWITCH_URL = 'wss://irc-ws.chat.twitch.tv:443';

function unescapeTag(v) {
  return v.replace(/\\(.)/g, (_, c) => ({ s: ' ', ':': ';', r: '\r', n: '\n', '\\': '\\' }[c] ?? c));
}

// "@tags :prefix COMMAND params :trailing" satırını parçalar
function parseLine(line) {
  let rest = line;
  const tags = {};
  if (rest.startsWith('@')) {
    const sp = rest.indexOf(' ');
    for (const part of rest.slice(1, sp).split(';')) {
      const eq = part.indexOf('=');
      if (eq < 0) tags[part] = '';
      else tags[part.slice(0, eq)] = unescapeTag(part.slice(eq + 1));
    }
    rest = rest.slice(sp + 1);
  }
  let prefix = '';
  if (rest.startsWith(':')) {
    const sp = rest.indexOf(' ');
    prefix = rest.slice(1, sp);
    rest = rest.slice(sp + 1);
  }
  let trailing = null;
  const t = rest.indexOf(' :');
  if (t >= 0) { trailing = rest.slice(t + 2); rest = rest.slice(0, t); }
  const [command, ...params] = rest.split(' ');
  return { tags, prefix, command, params, trailing };
}

// emotes=25:0-4,12-16/1902:6-10  -> mesajdaki yerleri [twemote:id:isim] ile değiştirir
function applyEmotes(text, emotesTag) {
  if (!emotesTag) return text;
  const ranges = [];
  for (const group of emotesTag.split('/')) {
    const [id, positions] = group.split(':');
    if (!id || !positions) continue;
    for (const p of positions.split(',')) {
      const [s, e] = p.split('-').map(Number);
      if (Number.isInteger(s) && Number.isInteger(e)) ranges.push({ id, start: s, end: e });
    }
  }
  ranges.sort((a, b) => a.start - b.start);
  const chars = Array.from(text);      // Twitch konumları karakter (code point) sayar
  let out = '';
  let pos = 0;
  for (const r of ranges) {
    if (r.start < pos || r.end >= chars.length) continue;
    out += chars.slice(pos, r.start).join('');
    const name = chars.slice(r.start, r.end + 1).join('').replace(/[\[\]]/g, '');
    out += `[twemote:${r.id}:${name}]`;
    pos = r.end + 1;
  }
  return out + chars.slice(pos).join('');
}

function toMessage({ tags, prefix, trailing }) {
  let text = trailing ?? '';
  const action = /^\u0001ACTION (.*?)\u0001?$/.exec(text);
  if (action) text = action[1];
  if (!text) return null;
  return {
    ...(Number(tags.bits) > 0 ? { event: 'bits', data: { amount: Number(tags.bits) } } : {}),
    id: tags.id || String(Math.random()),
    username: tags['display-name'] || prefix.split('!')[0] || 'anonim',
    login: prefix.split('!')[0].toLowerCase(),
    color: /^#[0-9a-f]{6}$/i.test(tags.color || '') ? tags.color : null,
    badges: (tags.badges || '').split(',').filter(Boolean).map((b) => b.split('/')[0]),
    text: applyEmotes(text, tags.emotes)
  };
}

// Moderatör silme / ban / chat temizleme olayları
function toRemoval({ command, tags, params, trailing }) {
  if (command === 'CLEARMSG') return tags['target-msg-id'] ? { id: tags['target-msg-id'] } : null;
  if (command === 'CLEARCHAT') return trailing ? { user: trailing.toLowerCase() } : { all: true };
  return null;
}

// Abonelik, hediye ve baskın bildirimleri
function toNotice({ tags, trailing }) {
  const kind = tags['msg-id'];
  const username = tags['msg-param-displayName'] || tags['display-name'] || tags.login || 'anonim';
  const make = (event, data) => ({
    id: tags.id || String(Math.random()), username, login: String(tags.login || '').toLowerCase(),
    color: null, badges: [], text: applyEmotes(trailing ?? '', tags.emotes), event, data
  });
  if (kind === 'sub' || kind === 'resub') return make('sub', { months: Number(tags['msg-param-cumulative-months']) || 1 });
  if (kind === 'submysterygift') return make('subgift', { count: Number(tags['msg-param-mass-gift-count']) || 1 });
  if (kind === 'subgift' && !tags['msg-param-community-gift-id']) return make('subgift', { recipient: tags['msg-param-recipient-display-name'] });
  if (kind === 'raid') return make('raid', { viewers: Number(tags['msg-param-viewerCount']) || 0 });
  return null;
}

function connectTwitch({ channel, onMessage, onStatus, onRemove, onRoom }) {
  if (!/^[a-z0-9_]{1,25}$/.test(channel)) throw new Error('Twitch kanal adı geçersiz.');
  const WebSocket = require('ws');     // Electron'un Node'unda hazır WebSocket yok
  let ws = null;
  let closed = false;
  let retry = 0;
  let timer = null;

  const open = () => {
    ws = new WebSocket(TWITCH_URL);
    ws.on('open', () => {
      ws.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      ws.send('PASS SCHMOOPIIE');
      ws.send(`NICK justinfan${10000 + Math.floor(Math.random() * 80000)}`);
      ws.send(`JOIN #${channel}`);
    });
    ws.on('message', (data) => {
      for (const line of data.toString().split('\r\n')) {
        if (!line) continue;
        const m = parseLine(line);
        switch (m.command) {
          case 'PING': ws.send(`PONG :${m.trailing ?? 'tmi.twitch.tv'}`); break;
          case '366': retry = 0; onStatus?.({ state: 'connected', text: 'Bağlandı' }); break;
          case 'PRIVMSG': { const msg = toMessage(m); if (msg) onMessage(msg); break; }
          case 'USERNOTICE': { const n = toNotice(m); if (n) onMessage(n); break; }
          case 'ROOMSTATE': if (m.tags['room-id']) onRoom?.({ id: m.tags['room-id'], login: channel }); break;
          case 'CLEARMSG':
          case 'CLEARCHAT': { const r = toRemoval(m); if (r) onRemove?.(r); break; }
          case 'RECONNECT': ws.close(); break;
          case 'NOTICE': onStatus?.({ state: 'error', text: m.trailing || 'Twitch bildirimi' }); break;
        }
      }
    });
    ws.on('error', (e) => onStatus?.({ state: 'error', text: `Twitch bağlantı hatası: ${e.message}` }));
    ws.on('close', () => {
      if (closed) return;
      retry++;
      onStatus?.({ state: 'connecting', text: 'Twitch bağlantısı koptu, tekrar deneniyor…' });
      timer = setTimeout(open, Math.min(30000, 1000 * 2 ** Math.min(retry, 5)));
    });
  };

  open();
  return () => { closed = true; clearTimeout(timer); try { ws?.close(); } catch {} };
}

module.exports = { connectTwitch, parseLine, applyEmotes, toMessage, toRemoval, toNotice };
