# Chat Overlay (Kick, Twitch, YouTube, TikTok)

Kick, Twitch, YouTube ve TikTok chatini oyunun ya da videonun üstünde şeffaf gösteren küçük bir program. Dört platforma aynı anda bağlanabilirsin. Tıklamalar alttaki pencereye geçer.

## Kurulum

**Hazır kurulum (önerilen):** GitHub'daki *Releases* sayfasından `ChatOverlay-Setup-x.y.z.exe` dosyasını indir ve çalıştır (Node.js gerekmez). Taşınabilir sürüm için `Portable` dosyası var. Kurulu sürüm kendini otomatik günceller. (Release için depoda `v1.0.0` gibi bir etiket oluşturmak yeterli, GitHub Actions derler.)

**Kaynaktan:** Node.js 20+ kur, sonra:

```bash
npm install
npm start
```

## Kullanım

İlk açılışta ayar paneli açılır. İstediğin platformların kanalını yaz, **Bağlan**'a bas. Boş bıraktığın platform kapanır.

| Platform | Ne yazacaksın |
|---|---|
| Kick, Twitch, TikTok | kanal / kullanıcı adı (link de olur) |
| YouTube | `@kanaladı`, kanal adı ya da yayın linki. yayın canlı olmalı |

Kısayollar (panelden değiştirilebilir): `Ctrl+Shift+L` ayar/taşıma modu, `Ctrl+Shift+K` göster/gizle. Ayar modunda pencereyi sürükleyebilir, sağ alt köşeden boyutlandırabilirsin.

## Özellikler

- 4 platform aynı anda, her mesajda platform rozeti
- 7TV, BetterTTV ve FrankerFaceZ emote'ları
- Abonelik, hediye, baskın, bits, bağış ve üyelik bildirimleri (Kick, Twitch, YouTube; TikTok'ta hediye ve takip)
- Silinen / banlanan mesajlar ekrandan kalkar
- Engelli kelime ve kullanıcı, vurgulanacak kelimeler, bot ve `!komut` gizleme
- 4 tema, yazı boyutu, opaklık, kaybolma süresi, boyut, monitör seçimi
- Profiller (oyuna göre ayar kaydet/yükle)
- Sesli okuma (tümü, vurgulananlar ya da sadece bildirimler)
- OBS tarayıcı kaynağı: panelden aç, gösterilen adresi OBS'te *Tarayıcı kaynağı* olarak ekle (yalnızca bu bilgisayardan erişilir)
- Ekran kaydında gizleme seçeneği (yayından önce kendin test et)
- Türkçe / İngilizce arayüz

## Önemli

- Oyun **kenarlıksız pencere (borderless)** modunda olmalı, tam ekranda overlay görünmez.
- Resmi uygulama değil, platformlarla bağlantısı yok. Sadece okur, mesaj yazamaz, giriş istemez.
- Twitch anonim herkese açık bağlantı kullanır. **Kick, YouTube ve TikTok belgelenmemiş yolları kullanır**, platform değiştirirse çalışmayabilir (kodları `kick.js`, `youtube.js`, `tiktok.js`).
- TikTok kütüphanesi bağlantı imzası için üçüncü taraf bir servise (Euler Stream) kullanıcı adını gönderir.
- Emote'lar için 7tv.io, betterttv.net ve frankerfacez.com adreslerine istek atılır; panelden kapatılabilir.

## Sorun çıkarsa

- **Kick "Kanal bilgisi alınamadı":** Kick isteği engellemiş olabilir. `config.json` içine `chatroomId` ve `channelId` yaz (`%APPDATA%/Chat Overlay/config.json`).
- **Kick'te mesaj gelmiyor:** `DEBUG_RAW=1 npm start` ile ham olaylara bak.
- **YouTube "canlı yayın bulunamadı":** yayın canlı mı bak, direkt yayın linkini dene.
- **YouTube chat geç geliyor:** `youtube.js` başındaki `POLL_MAX_MS` değerini küçült.
- **TikTok bağlanmıyor:** kullanıcı canlı yayında olmalı; kütüphane güncel olmalı (`npm update tiktok-live-connector`).
- **Kısayol çalışmıyor:** başka program aynı kısayolu kullanıyor olabilir, panelden değiştir.

## Geliştirme

`npm test` birim testlerini çalıştırır. Otomatik güncelleme, derleme sırasında `scripts/set-repo.js` ile depo adını alır (GitHub Actions).

## Lisans

MIT
