/**
 * YouTube canlı yayın chat katmanı.
 *
 * UYARI: YouTube'un anahtarsız, resmi bir chat okuma yolu yok. Burada YouTube sitesinin kendi
 * kullandığı belgelenmemiş (innertube) istekleri kullanılıyor. Haber verilmeden değişebilir,
 * bir şey bozulursa sadece bu dosyayı düzeltmek yeterli.
 *
 *   connectYouTube({ target, onMessage, onStatus }) -> disconnect fonksiyonu
 *   target: @kanaladi, kanal linki, video linki ya da 11 haneli video ID'si
 *
 * v0.2.1 değişiklikleri:
 *  - "Top chat" (filtreli, geç gelen) yerine "Live chat" (filtresiz) görünümü okunuyor
 *  - Sorgu aralığı en fazla POLL_MAX_MS (eskiden 8 sn'ye kadar çıkıyordu)
 *  - Mesajlar bir seferde yığılmak yerine aralığa yayılarak akıyor
 *  - 404 durumunda başka adresler deneniyor (video ID / @kanal / /c/ / /user/), net hata mesajı
 *  - Boşluklu / özel karakterli kanal adı yazılırsa YouTube'da kanal aranıp bulunuyor
 *  - Chat isteği hata verirse sayfa yeniden okunup taze token ile devam ediliyor
 */

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
// Bir istek bu süre içinde cevap vermezse sonsuza kadar beklemek yerine hata göster
const PAGE_TIMEOUT_MS = 12000;
const CHAT_TIMEOUT_MS = 15000;

// Chat'i ne sıklıkla soracağız. YouTube genelde 5-10 sn öneriyor ama bu çok geç hissettiriyor.
// Çok sık sorarsan YouTube istekleri yavaşlatabilir; sorun olursa POLL_MAX_MS'i büyüt.
const POLL_MIN_MS = 800;
const POLL_MAX_MS = 2500;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function withTimeout(promise, ms, what) {
  let t;
  const timeout = new Promise((_, reject) => {
    t = setTimeout(() => reject(new Error(`${what} cevap vermedi (${ms / 1000} sn). internet ya da vpn engeli olabilir`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
}

function httpError(status) {
  const e = new Error(`HTTP ${status}`);
  e.status = status;
  return e;
}

// Kullanıcının yazdığı şeyden denenecek sayfa adreslerini çıkarır (sırayla denenir)
function watchCandidates(target) {
  const t = String(target ?? '').trim();
  if (!t) throw new Error('kanal adı ya da yayın linki yaz');

  const out = [];
  const add = (u) => { if (!out.includes(u)) out.push(u); };
  const watch = (id) => `https://www.youtube.com/watch?v=${id}`;

  if (/^https?:\/\//i.test(t) || /^(www\.|m\.)?(youtube\.com|youtu\.be)\//i.test(t)) {
    let u;
    try { u = new URL(/^https?:/i.test(t) ? t : `https://${t}`); }
    catch { throw new Error('link anlaşılamadı'); }

    const v = u.searchParams.get('v');
    if (v) { add(watch(v)); return out; }
    const m = /^\/(?:live|embed|shorts)\/([\w-]{11})/.exec(u.pathname);
    if (m) { add(watch(m[1])); return out; }
    if (u.hostname === 'youtu.be' && /^\/[\w-]{11}/.test(u.pathname)) { add(watch(u.pathname.slice(1, 12))); return out; }
    const ch = /^\/(@[^/?#]+|channel\/[\w-]+|c\/[^/?#]+|user\/[^/?#]+)/.exec(u.pathname);
    if (ch) { add(`https://www.youtube.com/${ch[1]}/live`); return out; }
    throw new Error('link anlaşılamadı');
  }

  const handle = t.replace(/^@/, '');
  // Boşluklu / özel karakterli adlar doğrudan adres olamaz; bunlar loadInfo'da YouTube aramasıyla çözülür
  if (!/^[\p{L}\p{N}._-]+$/u.test(handle)) return out;

  // 11 karakterli bir kanal adı video ID'si sanılmasın diye ID'yi sadece "@" yoksa ve ilk sırada deneriz,
  // 404 gelirse kanal adı olarak devam edilir.
  if (!t.startsWith('@') && /^[\w-]{11}$/.test(t)) add(watch(t));
  const h = encodeURIComponent(handle);
  add(`https://www.youtube.com/@${h}/live`);
  add(`https://www.youtube.com/c/${h}/live`);
  add(`https://www.youtube.com/user/${h}/live`);
  return out;
}

function toWatchUrl(target) { return watchCandidates(target)[0]; }

async function getText(url, what = 'youtube sayfası') {
  const { net } = require('electron');
  return withTimeout((async () => {
    const res = await net.fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'tr,en;q=0.8' } });
    if (!res.ok) throw httpError(res.status);
    return res.text();
  })(), PAGE_TIMEOUT_MS, what);
}

// Chat görünümlerinin başlangıç token'ları: "Canlı sohbet" (filtresiz, hızlı) ve varsayılan "Top chat" (ilk sürümde çalışan)
function pickContinuations(chat) {
  const items = chat?.header?.liveChatHeaderRenderer?.viewSelector?.sortFilterSubMenuRenderer?.subMenuItems ?? [];
  const tok = (i) => i?.continuation?.reloadContinuationData?.continuation;
  const liveItem =
    items.find((i) => /live|canl/i.test(i?.title ?? '') && tok(i)) ??
    (items.length > 1 ? items.filter(tok).at(-1) : null);
  const top = chat.continuations?.[0]?.reloadContinuationData?.continuation ?? null;
  return { live: tok(liveItem) ?? null, top };
}

// Sayfadan chat'in başlangıç bilgisini alır
function readPage(html) {
  const key = /"INNERTUBE_API_KEY":"([^"]+)"/.exec(html)?.[1];
  const version = /"INNERTUBE_CONTEXT_CLIENT_VERSION":"([^"]+)"/.exec(html)?.[1] ?? '2.20240101.00.00';
  const raw = /ytInitialData\s*=\s*(\{.+?\});\s*<\/script>/s.exec(html)?.[1];
  if (!key || !raw) throw new Error('sayfa okunamadı, youtube bi şey değiştirmiş olabilir');
  let data;
  try { data = JSON.parse(raw); } catch { throw new Error('youtube verisi çözülemedi'); }
  const chat = data?.contents?.twoColumnWatchNextResults?.conversationBar?.liveChatRenderer;
  if (!chat) throw new Error('şu an canlı yayın yok ya da chat kapalı');
  if (chat.isReplay) throw new Error('yayın bitmiş, canlı chat yok');
  const { live, top } = pickContinuations(chat);
  const continuation = live ?? top;
  if (!continuation) throw new Error('chat bilgisi bulunamadı');
  // fallback: canlı görünüm hata verirse eski, çalıştığı bilinen görünüme dön
  return { key, version, continuation, fallback: live && top && live !== top ? top : null };
}

// "Ahmet ✨ Oyun TV" ile "ahmetoyuntv" aynı sayılsın
const norm = (x) => String(x ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// JSON içinde belirli bir anahtarı taşıyan her nesneyi toplar
function collect(node, key, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) { for (const n of node) collect(n, key, out); return out; }
  if (node[key]) out.push(node[key]);
  for (const v of Object.values(node)) if (v && typeof v === 'object') collect(v, key, out);
  return out;
}

// YouTube'da kanal arar, adı en iyi tutan kanalın /live adresini döner (yoksa null)
async function searchChannelLive(name) {
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(name)}&sp=EgIQAg%253D%253D`;   // sp: sadece kanallar
  const html = await getText(url, 'youtube araması');
  const raw = /ytInitialData\s*=\s*(\{.+?\});\s*<\/script>/s.exec(html)?.[1];
  if (!raw) return null;
  let data;
  try { data = JSON.parse(raw); } catch { return null; }

  const channels = collect(data, 'channelRenderer').map((c) => ({
    title: c.title?.simpleText ?? c.title?.runs?.map((r) => r.text).join('') ?? '',
    path: c.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl
      ?? (c.channelId ? `/channel/${c.channelId}` : null)
  })).filter((c) => c.path && /^\/(@|channel\/)/.test(c.path));

  const want = norm(name);
  if (!want) return null;
  // yanlış kanala bağlanmamak için: önce tam eşleşme, sonra içerme
  const hit = channels.find((c) => norm(c.title) === want)
    ?? channels.find((c) => norm(c.title).includes(want) || (norm(c.title).length > 2 && want.includes(norm(c.title))));
  return hit ? { url: `https://www.youtube.com${hit.path}/live`, title: hit.title } : null;
}

// Adresleri sırayla dener; 404 ya da özel karakterli ad olursa YouTube aramasına düşer
async function loadInfo(target, say = () => {}) {
  const name = String(target ?? '').trim().replace(/^@/, '');
  const isLink = /^https?:\/\//i.test(name) || /^(www\.|m\.)?(youtube\.com|youtu\.be)\//i.test(name);
  let notFound = false;

  for (const url of watchCandidates(target)) {
    try {
      say('yayın sayfası açılıyor…');
      return readPage(await getText(url));
    } catch (e) {
      if (e.status === 404) { notFound = true; continue; }
      if (e.status) throw new Error(`sayfa açılamadı (HTTP ${e.status})`);
      throw e;
    }
  }

  if (!isLink) {
    let found = null;
    say(`"${name}" aranıyor…`);
    try { found = await searchChannelLive(name); }
    catch (e) { if (e.status) throw new Error(`arama açılamadı (HTTP ${e.status})`); throw e; }
    if (found) {
      say(`${found.title} kanalını buldum, yayın açılıyor…`);
      try { return readPage(await getText(found.url)); }
      catch (e) {
        if (e.status === 404) throw new Error(`${found.title} kanalını buldum ama yayın sayfası açılamadı (404)`);
        if (!e.status) throw new Error(`${found.title} kanalını buldum ama ${e.message}`);
        throw new Error(`sayfa açılamadı (HTTP ${e.status})`);
      }
    }
  }
  throw new Error(
    notFound || !isLink
      ? `"${String(target).trim()}" diye bi kanal bulamadım. kanalın @adını ya da direkt yayın linkini dene`
      : 'adres bulunamadı'
  );
}

function cleanName(s) { return String(s).replace(/[\[\]:]/g, '').trim() || 'emoji'; }

function runsToText(runs = []) {
  return runs.map((run) => {
    if (typeof run.text === 'string') return run.text;
    const em = run.emoji;
    if (!em) return '';
    if (em.isCustomEmoji) {
      const url = em.image?.thumbnails?.[0]?.url;
      return url ? `[ytemote:${encodeURIComponent(url)}:${cleanName(em.shortcuts?.[0] ?? 'emoji')}]` : cleanName(em.shortcuts?.[0] ?? '');
    }
    return em.emojiId || '';       // normal emojide emojiId karakterin kendisidir
  }).join('');
}

function badgesOf(list = []) {
  const out = [];
  for (const b of list) {
    const r = b.liveChatAuthorBadgeRenderer;
    if (!r) continue;
    if (r.icon?.iconType === 'OWNER') out.push('broadcaster');
    else if (r.icon?.iconType === 'MODERATOR') out.push('moderator');
    else if (r.customThumbnail) out.push('subscriber');    // kanal üyesi
  }
  return out;
}

function toMessage(action) {
  const item = action?.addChatItemAction?.item;
  let r, extra = null;
  if ((r = item?.liveChatTextMessageRenderer)) {
    /* normal mesaj */
  } else if ((r = item?.liveChatPaidMessageRenderer ?? item?.liveChatPaidStickerRenderer)) {
    extra = { event: 'donation', data: { amount: r.purchaseAmountText?.simpleText ?? '' } };
  } else if ((r = item?.liveChatMembershipItemRenderer)) {
    extra = { event: 'member', data: { text: runsToText(r.headerPrimaryText?.runs ?? r.headerSubtext?.runs) } };
  } else if (item?.liveChatSponsorshipsGiftPurchaseAnnouncementRenderer) {
    const g = item.liveChatSponsorshipsGiftPurchaseAnnouncementRenderer;
    const head = g.header?.liveChatSponsorshipsHeaderRenderer ?? {};
    r = { ...head, id: g.id, authorExternalChannelId: g.authorExternalChannelId };
    extra = { event: 'member', data: { text: runsToText(head.primaryText?.runs) } };
  } else return null;
  const text = runsToText(r.message?.runs);
  if (!text && !extra) return null;
  return {
    id: String(r.id ?? Math.random()),
    userId: r.authorExternalChannelId ?? null,
    username: r.authorName?.simpleText ?? 'anonim',
    color: null,
    badges: badgesOf(r.authorBadges),
    text,
    ...extra
  };
}

function toRemoval(action) {
  const one = action?.markChatItemAsDeletedAction?.targetItemId ?? action?.removeChatItemAction?.targetItemId;
  if (one) return { id: one };
  const user = action?.markChatItemsByAuthorAsDeletedAction?.externalChannelId
    ?? action?.removeChatItemByAuthorAction?.externalChannelId;
  return user ? { user } : null;
}

function connectYouTube({ target, onMessage, onStatus, onRemove }) {
  let closed = false;
  const pending = new Set();   // sırası gelmemiş mesajlar
  const say = (text) => { if (!closed) onStatus?.({ state: 'connecting', text }); };

  // Gelen mesajları poll aralığına yayar (yoksa hepsi aynı anda patlıyor)
  const emitSpread = (msgs, spanMs) => {
    const gap = Math.min(300, spanMs / Math.max(msgs.length, 1));
    msgs.forEach((m, i) => {
      if (i === 0) { onMessage(m); return; }
      const p = { msg: m };
      p.t = setTimeout(() => { pending.delete(p); if (!closed) onMessage(m); }, i * gap);
      pending.add(p);
    });
  };

  (async () => {
    try {
      const { net } = require('electron');
      let info = await loadInfo(target, say);
      if (closed) return;
      onStatus?.({ state: 'connected', text: 'Bağlandı' });

      let useFallback = false;           // canlı görünüm 400 verirse true olur
      const startToken = () => (useFallback && info.fallback) || info.continuation;
      let continuation = startToken();
      let first = true;                  // ilk cevaptaki eski mesajları gösterme
      let failures = 0;
      let reloads = 0;
      const seen = new Set();

      while (!closed) {
        let json;
        try {
          json = await withTimeout((async () => {
            const res = await net.fetch(`https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?key=${info.key}&prettyPrint=false`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
              body: JSON.stringify({
                context: { client: { clientName: 'WEB', clientVersion: info.version, hl: 'tr', gl: 'TR' } },
                continuation
              })
            });
            if (!res.ok) throw httpError(res.status);
            return res.json();
          })(), CHAT_TIMEOUT_MS, 'chat isteği');
          failures = 0;
        } catch (e) {
          if (closed) return;
          // Canlı görünümün token'ı reddedildi: varsayılan görünümle devam et
          if (e.status === 400 && !useFallback && info.fallback) {
            console.warn('[youtube] canlı görünüm 400 verdi, varsayılan chat görünümüne geçiliyor');
            useFallback = true;
            continuation = startToken();
            first = true;
            failures = 0;
            continue;
          }
          if (++failures >= 3) {
            // Token bayatlamış olabilir: sayfayı yeniden okuyup taze token ile devam et
            if (reloads >= 3) throw new Error(`chat bağlantısı koptu (${e.message}${useFallback ? ', varsayılan görünüm' : ''})`);
            reloads++;
            failures = 0;
            info = await loadInfo(target, say);
            continuation = startToken();
            first = true;
            continue;
          }
          await sleep(1500);
          continue;
        }
        if (closed) return;
        reloads = 0;

        const lc = json?.continuationContents?.liveChatContinuation;
        const next = lc?.continuations?.[0];
        const cont = next?.invalidationContinuationData ?? next?.timedContinuationData ?? next?.reloadContinuationData;
        if (!lc || !cont?.continuation) {
          onStatus?.({ state: 'error', text: 'yayın bitmiş ya da chat kapanmış' });
          return;
        }
        continuation = cont.continuation;

        const wait = Math.min(POLL_MAX_MS, Math.max(POLL_MIN_MS, Number(cont.timeoutMs) || 2000));

        const batch = [];
        for (const action of lc.actions ?? []) {
          const removal = toRemoval(action);
          if (removal) {
            // Henüz ekrana basılmamış olanları da ayıkla
            const hit = (m) => m.id === removal.id || (removal.user && m.userId === removal.user);
            for (let i = batch.length - 1; i >= 0; i--) if (hit(batch[i])) batch.splice(i, 1);
            for (const p of pending) if (hit(p.msg)) { clearTimeout(p.t); pending.delete(p); }
            onRemove?.(removal);
            continue;
          }
          const msg = toMessage(action);
          if (!msg || seen.has(msg.id)) continue;
          seen.add(msg.id);
          if (seen.size > 500) seen.delete(seen.values().next().value);
          if (!first) batch.push(msg);
        }
        first = false;
        if (batch.length) emitSpread(batch, wait);
        await sleep(wait);
      }
    } catch (e) {
      console.error('[youtube]', e);
      if (!closed) onStatus?.({ state: 'error', text: e.message });
    }
  })();

  return () => { closed = true; for (const p of pending) clearTimeout(p.t); pending.clear(); };
}

module.exports = { connectYouTube, toWatchUrl, watchCandidates, readPage, toMessage, toRemoval, runsToText };
