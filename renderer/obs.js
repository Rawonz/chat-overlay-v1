const chatEl = document.getElementById('chat');
let cfg = null;
const source = new EventSource('/events');
const on = (type, fn) => source.addEventListener(type, (e) => fn(JSON.parse(e.data)));

on('config', (c) => {
  cfg = c;
  document.body.dataset.theme = c.theme;
  document.documentElement.style.setProperty('--fs', c.fontSize + 'px');
  chatEl.style.opacity = c.opacity;
});
on('chat', (msg) => {
  if (!cfg || window.filter.shouldHide(msg, cfg)) return;
  const el = window.render.build(msg, cfg);
  chatEl.append(el);
  while (chatEl.children.length > cfg.maxMessages) chatEl.firstElementChild.remove();
  if (cfg.fadeSeconds > 0) setTimeout(() => window.render.fadeOut(el), cfg.fadeSeconds * 1000);
});
on('remove', (r) => { for (const el of [...chatEl.children]) if (window.filter.matchesRemoval(el.data, r)) el.remove(); });
