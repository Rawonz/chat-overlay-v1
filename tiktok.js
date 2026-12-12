/**
 * TikTok canlı chat (resmi olmayan). tiktok-live-connector kütüphanesi bağlantı imzası için
 * üçüncü taraf bir servise (Euler Stream) kullanıcı adını gönderir. Giriş bilgisi istenmez.
 */
const str = (v) => (v === undefined || v === null || v === '' ? null : String(v));

function who(data) {
  const u = data?.user ?? {};
  const id = u.uniqueId || u.displayId || '';
  return { username: u.nickname || id || 'anonim', userId: str(u.userId ?? u.idStr ?? u.id), login: String(id).toLowerCase() };
}
const base = (data) => ({ id: str(data?.common?.msgId) ?? String(Math.random()), badges: [], color: null, ...who(data) });

const toChat = (data) => {
  const text = data?.comment ?? data?.content;
  return text ? { ...base(data), text } : null;
};
const toGift = (data) => {
  const gift = data?.giftDetails ?? data?.gift ?? {};
  if (gift.giftType === 1 && !data.repeatEnd) return null;   // seri hediye: yalnızca bitince göster
  return { ...base(data), text: '', event: 'gift', data: { gift: gift.giftName || gift.name || 'hediye', count: data.repeatCount || 1 } };
};
const toRemovals = (data) => [
  ...(data?.deleteMsgIdsList ?? []).map((id) => ({ id: String(id) })),
  ...(data?.deleteUserIdsList ?? []).map((user) => ({ user: String(user) }))
];

function connectTikTok({ channel, onMessage, onStatus, onRemove }) {
  if (!/^[a-z0-9._]{2,30}$/.test(channel)) throw new Error('TikTok kullanıcı adı geçersiz.');
  const { TikTokLiveConnection } = require('tiktok-live-connector');
  let closed = false, conn = null, timer = null, retry = 0;

  const again = (why) => {
    if (closed || timer) return;
    retry++;
    onStatus?.({ state: 'error', text: `TikTok: ${why}, tekrar deneniyor…` });
    timer = setTimeout(() => { timer = null; open(); }, Math.min(120000, 5000 * 2 ** Math.min(retry, 5)));
  };

  async function open() {
    if (closed) return;
    const c = new TikTokLiveConnection(channel, { processInitialData: false });
    conn = c;
    const live = (fn) => (data) => { if (!closed && conn === c) fn(data); };
    c.on('chat', live((d) => { const m = toChat(d); if (m) onMessage(m); }));
    c.on('gift', live((d) => { const m = toGift(d); if (m) onMessage(m); }));
    c.on('follow', live((d) => onMessage({ ...base(d), text: '', event: 'follow', data: {} })));
    c.on('imDelete', live((d) => toRemovals(d).forEach((r) => onRemove?.(r))));
    c.on('disconnected', live(() => again('bağlantı koptu')));
    c.on('error', live((e) => console.error('[tiktok]', e?.info ?? e?.message ?? e)));
    try {
      await c.connect();
      if (closed) return c.disconnect();
      retry = 0;
      onStatus?.({ state: 'connected', text: 'Bağlandı' });
    } catch (e) {
      if (!closed) again(e?.message || 'bağlanamadı');
    }
  }

  open();
  return () => { closed = true; clearTimeout(timer); Promise.resolve(conn?.disconnect()).catch(() => {}); };
}

module.exports = { connectTikTok, toChat, toGift, toRemovals };
