/* Mesaj çizimi: hem overlay hem OBS sayfası kullanır. innerHTML yok. */
(function () {
  const NAMES = { kick: 'Kick', twitch: 'Twitch', youtube: 'YouTube', tiktok: 'TikTok' };
  const EMOTE_RE = /\[(emote|twemote|ytemote|xemote):([^:\]]+):([^\]]+)\]/g;
  const HOSTS = {
    ytemote: /^(([\w-]+\.)*(ggpht\.com|googleusercontent\.com)|www\.gstatic\.com)$/,
    xemote: /^(cdn\.7tv\.app|cdn\.betterttv\.net|cdn\.frankerfacez\.com)$/
  };

  // Emote adresini yalnızca bildiğimiz sitelerden kabul et (chat'e yazılan sahte etiketlere karşı)
  function emoteUrl(kind, id) {
    if (kind === 'emote') return /^\d+$/.test(id) ? `https://files.kick.com/emotes/${id}/fullsize` : null;
    if (kind === 'twemote') return /^[\w-]+$/.test(id) ? `https://static-cdn.jtvnw.net/emoticons/v2/${id}/default/dark/2.0` : null;
    try {
      const u = new URL(decodeURIComponent(id));
      return u.protocol === 'https:' && HOSTS[kind].test(u.hostname) ? u.href : null;
    } catch { return null; }
  }

  function describe(msg, lang) {
    const d = msg.data ?? {};
    const tr = lang !== 'en';
    switch (msg.event) {
      case 'sub': return d.months > 1 ? (tr ? `${d.months} aydır abone` : `subscribed for ${d.months} months`) : (tr ? 'abone oldu' : 'subscribed');
      case 'subgift': return d.recipient ? (tr ? `${d.recipient} kişisine abonelik hediye etti` : `gifted a sub to ${d.recipient}`)
        : (tr ? `${d.count || 1} abonelik hediye etti` : `gifted ${d.count || 1} subs`);
      case 'raid': return tr ? `${d.viewers} izleyiciyle baskın yaptı` : `raided with ${d.viewers} viewers`;
      case 'gift': return tr ? `${d.gift} gönderdi ×${d.count || 1}` : `sent ${d.gift} ×${d.count || 1}`;
      case 'follow': return tr ? 'takip etti' : 'followed';
      case 'bits': return `${d.amount} bits`;
      case 'donation': return String(d.amount || '');
      case 'member': return d.text || (tr ? 'üye oldu' : 'became a member');
      default: return '';
    }
  }

  function renderText(parent, text) {
    let last = 0;
    for (const m of String(text).matchAll(EMOTE_RE)) {
      if (m.index > last) parent.append(text.slice(last, m.index));
      const url = emoteUrl(m[1], m[2]);
      if (url) {
        const img = document.createElement('img');
        img.className = 'emote';
        img.alt = m[3];
        img.src = url;
        parent.append(img);
      } else parent.append(m[3]);
      last = m.index + m[0].length;
    }
    if (last < text.length) parent.append(text.slice(last));
  }

  function span(cls, text) {
    const s = document.createElement('span');
    s.className = cls;
    s.textContent = text;
    return s;
  }

  function build(msg, cfg) {
    const el = document.createElement('div');
    el.className = 'msg';
    el.data = { platform: msg.platform, id: msg.id, userId: msg.userId, login: msg.login };
    const badges = msg.badges ?? [];
    if (badges.some((b) => /moderator|broadcaster/i.test(b))) el.classList.add('mod');
    if (badges.some((b) => /subscriber|sub_gifter|founder|^og$/i.test(b))) el.classList.add('sub');
    if (window.filter.isHighlight(msg, cfg)) el.classList.add('mention');
    const badge = span('platform ' + msg.platform, (NAMES[msg.platform] || '?').slice(0, msg.platform === 'tiktok' ? 2 : 1));
    badge.title = NAMES[msg.platform] || '';
    el.append(badge);
    const name = span('name', msg.username);
    if (msg.color) name.style.color = msg.color;
    el.append(name);
    if (msg.event) {
      el.classList.add('event');
      el.append(span('what', describe(msg, cfg.language) + (msg.text ? ' · ' : '')));
    }
    renderText(el, msg.text || '');
    return el;
  }

  function fadeOut(el) {
    el.classList.add('out');
    setTimeout(() => el.remove(), 650);
  }

  window.render = { NAMES, build, describe, fadeOut };
})();
