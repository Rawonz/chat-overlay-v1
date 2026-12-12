/* Mesaj filtreleme kuralları (arayüzden bağımsız, test edilebilir) */
(function (api) {
  api.list = (s) => String(s ?? '').toLocaleLowerCase('tr').split(',').map((x) => x.trim()).filter(Boolean);
  const user = (s) => String(s ?? '').toLocaleLowerCase('tr').replace(/^@/, '');
  api.plain = (s) => String(s).replace(/\[(?:emote|twemote|ytemote|xemote):[^:\]]+:([^\]]+)\]/g, '$1');
  const lower = (s) => api.plain(s).toLocaleLowerCase('tr');

  api.shouldHide = (msg, cfg) => {
    if (msg.event && !cfg.showEvents && msg.event !== 'bits' && msg.event !== 'donation') return true;
    const name = user(msg.username);
    if (api.list(cfg.blockedUsers).map(user).includes(name)) return true;
    const text = lower(msg.text);
    if (api.list(cfg.blockedWords).some((w) => text.includes(w))) return true;
    if (msg.event) return false;
    if (cfg.hideCommands && text.trim().startsWith('!')) return true;
    return !!cfg.hideBots && cfg.bots.includes(String(msg.username).toLowerCase().replace(/^@/, ''));
  };
  api.isHighlight = (msg, cfg) => {
    const text = lower(msg.text);
    const own = Object.values(cfg.channels ?? {}).filter(Boolean).map((c) => '@' + user(c).replace(/^@/, ''));
    return [...own, ...api.list(cfg.highlightWords)].some((w) => text.includes(w));
  };
  api.matchesRemoval = (data, r) => data.platform === r.platform &&
    !!(r.all || (r.id && data.id === r.id) || (r.user && (data.userId === r.user || data.login === r.user)));
})(typeof module === 'object' ? module.exports : (window.filter = {}));
