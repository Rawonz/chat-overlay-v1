/** 7TV, BetterTTV ve FrankerFaceZ emote'ları. Mesajdaki emote adlarını [xemote:url:ad] etiketine çevirir. */
const TAG = /(\[(?:emote|twemote|ytemote|xemote):[^\]]*\])/;

const seven = (list = []) => list.map((e) => [e.name, `https://cdn.7tv.app/emote/${e.data?.id ?? e.id}/2x.webp`]);
const bttv = (list = []) => list.map((e) => [e.code, `https://cdn.betterttv.net/emote/${e.id}/2x`]);
const ffz = (sets = {}) => Object.values(sets).flatMap((s) => s.emoticons ?? [])
  .map((e) => [e.name, e.urls?.['2'] ?? e.urls?.['1']])
  .filter(([, u]) => u).map(([n, u]) => [n, u.startsWith('//') ? 'https:' + u : u]);

function createEmoteStore(fetchJson) {
  const global = new Map();
  const channel = {};          // platform -> Map
  let globalLoaded = null;

  // Bir sağlayıcı cevap vermezse diğerleri yine yüklensin
  const addAll = async (map, jobs) => {
    const results = await Promise.allSettled(jobs.map(async ([url, pick]) => pick(await fetchJson(url))));
    for (const r of results) if (r.status === 'fulfilled') for (const [n, u] of r.value) if (n && u) map.set(n, u);
    return results.filter((r) => r.status === 'fulfilled').length;
  };

  function loadGlobal() {
    globalLoaded ??= addAll(global, [
      ['https://7tv.io/v3/emote-sets/global', (j) => seven(j.emotes)],
      ['https://api.betterttv.net/3/cached/emotes/global', bttv],
      ['https://api.frankerfacez.com/v1/set/global', (j) => ffz(j.sets)]
    ]).then((ok) => { if (!ok) globalLoaded = null; });
    return globalLoaded;
  }

  async function loadChannel(platform, { id, login }) {
    const map = new Map();
    channel[platform] = map;
    const jobs = [];
    if (id) jobs.push([`https://7tv.io/v3/users/${platform}/${encodeURIComponent(id)}`, (j) => seven(j.emote_set?.emotes)]);
    if (platform === 'twitch' && id) jobs.push([`https://api.betterttv.net/3/cached/users/twitch/${encodeURIComponent(id)}`,
      (j) => bttv([...(j.channelEmotes ?? []), ...(j.sharedEmotes ?? [])])]);
    if (platform === 'twitch' && login) jobs.push([`https://api.frankerfacez.com/v1/room/${encodeURIComponent(login)}`, (j) => ffz(j.sets)]);
    await Promise.all([loadGlobal(), addAll(map, jobs)]);
  }

  function apply(platform, text) {
    const own = channel[platform];
    if (!global.size && !own?.size) return text;
    return String(text).split(TAG).map((part, i) => (i % 2 ? part : part.split(/(\s+)/).map((word) => {
      const url = own?.get(word) ?? global.get(word);
      return url ? `[xemote:${encodeURIComponent(url)}:${word.replace(/[\[\]:]/g, '') || 'emote'}]` : word;
    }).join(''))).join('');
  }

  const forget = (platform) => { delete channel[platform]; };
  return { loadGlobal, loadChannel, apply, forget };
}

module.exports = { createEmoteStore };
