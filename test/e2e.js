const Module = require('module'), assert = require('assert'), http = require('http');
const { app, BrowserWindow } = require('electron');
const hooks = {}, stopped = [];
const fake = (p) => (o) => { hooks[p] = o; return () => stopped.push(p); };
const orig = Module._load;
Module._load = function (req, ...a) {
  if (req === './kick') { const real = orig.call(this, req, ...a); return { ...real, resolveChannel: async () => ({ chatroomId: 1, channelId: 2, userId: 3 }), connectKick: async (o) => fake('kick')(o) }; }
  if (req === './twitch') return { connectTwitch: fake('twitch') };
  if (req === './youtube') return { connectYouTube: fake('youtube') };
  if (req === './tiktok') return { connectTikTok: fake('tiktok') };
  return orig.call(this, req, ...a);
};
app.setPath('userData', process.env.DATA_DIR);
require(process.env.APP_DIR + '/main.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (m) => console.log('GECTI', m);
app.whenReady().then(async () => {
  try {
    await wait(2000);
    const win = BrowserWindow.getAllWindows()[0];
    const errors = [];
    win.webContents.on('console-message', (e) => { if ((e.level ?? e) === 'error' || e.level === 3) errors.push(e.message ?? ''); });
    const js = (c) => win.webContents.executeJavaScript(c);
    const texts = () => js("[...document.querySelectorAll('.msg')].map(e=>e.textContent)");
    const msg = (p, id, username, text, extra = {}) => hooks[p].onMessage({ id, username, text, badges: [], color: null, ...extra });
    const click = (id) => js(`document.getElementById('${id}').click()`);
    const set = (id, v) => js(`(()=>{const i=document.getElementById('${id}'); i.value=${JSON.stringify(v)}; i.dispatchEvent(new Event(i.tagName==='SELECT'?'change':'input'))})()`);

    assert.strictEqual(await js("document.getElementById('panel').hidden"), false); ok('ilk açılışta panel açık');
    for (const p of ['kick', 'twitch', 'youtube', 'tiktok']) await set('ch-' + p, 'kanal');
    await click('connectBtn'); await wait(600);
    assert.deepStrictEqual(Object.keys(hooks).sort(), ['kick', 'tiktok', 'twitch', 'youtube']); ok('dört platform aynı anda');

    msg('kick', '1', 'ali', 'selam'); msg('twitch', '1', 'Veli', 'merhaba', { login: 'veli' }); msg('tiktok', '4', 'tt', 'hey @kanal');
    msg('youtube', '5', 'can', 'x', { userId: 'UC1' });
    msg('twitch', '6', 'Abo', 'tebrikler', { event: 'sub', data: { months: 3 } });
    await wait(300);
    const t = await texts();
    assert.strictEqual(t.length, 5); assert(t.some((x) => x.includes('3 aydır abone'))); assert(t.some((x) => x.startsWith('Ti')));
    assert.strictEqual(await js("document.querySelectorAll('.msg.mention').length"), 1);
    assert.strictEqual(await js("document.querySelectorAll('.msg.event').length"), 1); ok('mesajlar, bildirim, vurgu, tiktok rozeti');

    hooks.twitch.onRemove({ id: '1' }); await wait(200);
    assert.strictEqual((await texts()).length, 4);
    hooks.youtube.onRemove({ user: 'UC1' }); await wait(200);
    assert.strictEqual((await texts()).length, 3); ok('silme ve ban');

    await set('showEvents', ''); await js("(()=>{const i=document.getElementById('showEvents'); i.checked=false; i.dispatchEvent(new Event('change'))})()");
    msg('twitch', '7', 'Abo2', '', { event: 'sub', data: { months: 1 } }); await wait(200);
    assert.strictEqual((await texts()).length, 3); ok('bildirimler kapatılabiliyor');

    // OBS
    await js("(()=>{const i=document.getElementById('obsEnabled'); i.checked=true; i.dispatchEvent(new Event('change'))})()"); await wait(500);
    const page = await new Promise((res, rej) => http.get('http://127.0.0.1:4747/', (r) => { let b=''; r.on('data', (c) => b += c); r.on('end', () => res({ s: r.statusCode, b })); }).on('error', rej));
    assert.strictEqual(page.s, 200); assert(page.b.includes('obs.js'));
    const bad = await new Promise((res) => http.get({ host: '127.0.0.1', port: 4747, path: '/', headers: { Host: 'evil.com' } }, (r) => res(r.statusCode)));
    assert.strictEqual(bad, 403);
    const evs = await new Promise((res) => { const got = []; const rq = http.get('http://127.0.0.1:4747/events', (r) => { r.on('data', (c) => { got.push(c.toString()); }); setTimeout(() => { msg('kick', '20', 'obsuser', 'obs mesajı'); }, 200); setTimeout(() => { rq.destroy(); res(got.join('')); }, 800); }); });
    assert(evs.includes('event: config') && evs.includes('event: chat') && evs.includes('obs mesajı')); ok('OBS sunucusu (sayfa, olaylar, host koruması)');
    const jsFile = await new Promise((res) => http.get('http://127.0.0.1:4747/render.js', (r) => res(r.statusCode)));
    assert.strictEqual(jsFile, 200);

    // tema, dil, profil, kısayol
    await set('theme', 'neon'); assert.strictEqual(await js('document.body.dataset.theme'), 'neon');
    await set('language', 'en'); await wait(200);
    assert.strictEqual(await js("document.getElementById('connectBtn').textContent"), 'Connect (empty ones disconnect)'); ok('tema ve dil');
    await set('profileName', 'oyun1'); await click('profileSave'); await wait(200);
    await set('theme', 'light'); await set('fontSize', 30); await wait(100);
    await set('profileList', 'oyun1'); await click('profileLoad'); await wait(300);
    assert.strictEqual(await js('document.body.dataset.theme'), 'neon'); assert.strictEqual(await js("document.getElementById('fontSize').value"), '18'); ok('profil kaydet/yükle');
    await click('profileDelete'); await wait(200); assert.strictEqual(await js("document.getElementById('profileList').options.length"), 0); ok('profil sil');
    const cfg = await js('window.overlay.getConfig()');
    assert(!JSON.stringify(cfg).includes('__proto__'));
    let c2 = await js("window.overlay.setHotkey('edit','Ctrl+Alt+K')"); assert.strictEqual(c2.hotkeys.edit, 'Ctrl+Alt+K');
    c2 = await js("window.overlay.setHotkey('toggle','Ctrl+Alt+K')"); assert.strictEqual(c2.hotkeys.toggle, 'Ctrl+Shift+K'); ok('kısayol değişimi ve çakışma reddi');
    c2 = await js("window.overlay.setConfig({ width: 99999, height: 1, hotkeys: {edit:'x'}, channels: {} })");
    assert.strictEqual(c2.bounds.width, 900); assert.strictEqual(c2.bounds.height, 160); assert.strictEqual(c2.hotkeys.edit, 'Ctrl+Alt+K'); ok('ayar sınırları ve izinli anahtarlar');
    const disp = await js('window.overlay.getDisplays()'); assert(disp.length >= 1); ok('monitör listesi');

    // süre dolması
    await js("window.overlay.setConfig({fadeSeconds:1})"); await wait(100); await js("cfg.fadeSeconds=1");
    msg('kick', '30', 'z', 'bekle'); await wait(1500);
    assert((await texts()).some((x) => x.includes('bekle')));
    win.webContents.send('mode', { editMode: false }); await wait(1000);
    assert(!(await texts()).some((x) => x.includes('bekle'))); ok('düzenleme modunda takılan mesaj düzeldi');

    await set('ch-twitch', ''); await click('connectBtn'); await wait(400);
    assert(stopped.includes('twitch')); ok('boş alan bağlantıyı kapatıyor');
    win.webContents.send('mode', { editMode: true }); await wait(300);
    require('fs').writeFileSync('/tmp/co/shot.png', (await win.webContents.capturePage()).toPNG());
    const real = errors.filter((e) => !/Failed to load resource|net::/.test(e));
    assert.deepStrictEqual(real, []); ok('konsol hatası yok');
    app.exit(0);
  } catch (e) { console.error('KALDI', e.stack || e.message); app.exit(1); }
});
