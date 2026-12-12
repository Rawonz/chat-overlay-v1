(function () {
  // anahtar: [Türkçe, English]
  const T = {
    drag: ['Sürükleyerek taşı · köşeden boyutlandır · kilitlemek için kısayol', 'Drag to move · resize from corner · use hotkey to lock'],
    connect: ['Bağlan (boş olanlar kapanır)', 'Connect (empty ones disconnect)'],
    channel: ['kanal adı', 'channel name'], ytChannel: ['@kanal ya da yayın linki', '@channel or stream link'],
    look: ['Görünüm', 'Appearance'], filters: ['Filtreler', 'Filters'], system: ['Sistem', 'System'], extra: ['Ses ve OBS', 'Speech and OBS'], profiles: ['Profiller', 'Profiles'],
    theme: ['Tema', 'Theme'], classic: ['Klasik', 'Classic'], neon: ['Neon', 'Neon'], minimal: ['Sade', 'Minimal'], light: ['Açık', 'Light'],
    fontSize: ['Yazı boyutu', 'Font size'], opacity: ['Opaklık', 'Opacity'], fade: ['Kaybolma (sn, 0 = kalıcı)', 'Fade after (s, 0 = never)'],
    max: ['En fazla mesaj', 'Max messages'], width: ['Genişlik', 'Width'], height: ['Yükseklik', 'Height'], monitor: ['Monitör', 'Monitor'],
    thirdParty: ['7TV / BTTV / FFZ emote\'ları', '7TV / BTTV / FFZ emotes'], events: ['Abonelik, hediye, baskın bildirimleri', 'Sub, gift and raid alerts'],
    hideCommands: ['!komut mesajlarını gizle', 'Hide !commands'], hideBots: ['Bot mesajlarını gizle', 'Hide bots'],
    blockedWords: ['Engelli kelimeler', 'Blocked words'], blockedUsers: ['Engelli kullanıcılar', 'Blocked users'], highlight: ['Vurgulanacak kelimeler', 'Highlight words'], comma: ['virgülle ayır', 'comma separated'],
    tts: ['Sesli okuma', 'Read aloud'], off: ['Kapalı', 'Off'], all: ['Tüm mesajlar', 'All messages'], highlights: ['Vurgulananlar', 'Highlighted'], eventsOnly: ['Bildirimler', 'Alerts'], rate: ['Okuma hızı (%)', 'Speech rate (%)'],
    obs: ['OBS tarayıcı kaynağını aç', 'Enable OBS browser source'], obsHint: ['OBS adresi:', 'OBS URL:'],
    capture: ['Ekran kaydında / yayında gizle', 'Hide from screen capture'], login: ['Windows ile birlikte başlat', 'Start with Windows'],
    hkEdit: ['Ayar kısayolu', 'Settings hotkey'], hkToggle: ['Gizle/göster kısayolu', 'Show/hide hotkey'], language: ['Dil', 'Language'],
    save: ['Kaydet', 'Save'], load: ['Yükle', 'Load'], del: ['Sil', 'Delete'], profileName: ['profil adı (örn. valorant)', 'profile name (e.g. valorant)'],
    quit: ['Overlay\'i kapat', 'Quit overlay'], first: ['kanal adını yazıp Bağlan\'a bas', 'enter a channel and press Connect']
  };
  // Bağlantı katmanlarından gelen Türkçe durum metinlerinin İngilizcesi
  const STATUS = [
    [/bağlanıyo…/, 'connecting…'], [/tekrar deneniyor…/, 'retrying…'], [/bağlantı hatası/, 'connection error'], [/bağlantısı koptu|bağlantı koptu/, 'connection lost'],
    [/bağlanamadı/, 'could not connect'], [/Kanal bilgisi alınamadı/, 'could not get channel info'], [/şu an canlı yayın yok ya da chat kapalı/, 'not live or chat is off'],
    [/yayın bitmiş.*$/, 'stream ended'], [/yayın sayfası açılıyor…/, 'opening stream page…'], [/aranıyor…/, 'searching…'], [/kısayol kullanılamıyor/, 'hotkey unavailable'],
    [/OBS sunucusu açılamadı/, 'could not start OBS server']
  ];
  window.i18n = {
    t: (key, lang) => (T[key] ? T[key][lang === 'en' ? 1 : 0] : key),
    status: (text, lang) => (lang === 'en' ? STATUS.reduce((s, [re, en]) => s.replace(re, en), text) : text),
    apply(lang) {
      document.documentElement.lang = lang;
      for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = this.t(el.dataset.i18n, lang);
      for (const el of document.querySelectorAll('[data-i18n-ph]')) el.placeholder = this.t(el.dataset.i18nPh, lang);
    }
  };
})();
