# Mac mini'de çalıştırma

Uygulama iki süreçtir: web sunucusu (`pnpm start`) ve zamanlanmış işler (`pnpm worker`).
Worker tek yazıcıdır: fiyatları eşitler, her işlem günü 16:15 New York'tan sonra değer kaydını yazar,
Mac uyuduysa açılışta eksik günleri telafi eder ve her gece 03:00'te yedek alır.

## 1. İlk kurulum

```bash
git clone https://github.com/mkarslantas/yatirim-defteri.git ~/yatirim-defteri
cd ~/yatirim-defteri
pnpm install
cp .env.example .env.local   # APP_PASSCODE ve SESSION_SECRET'ı doldur
pnpm db:seed
pnpm prices:sync             # 29.08.2026'dan bugüne fiyat, kur ve değer kayıtları
pnpm prices:check-opening    # şartnamedeki 9.696 $ açılış değeri sorusu
pnpm build
```

## 2. Sürekli çalıştırma (launchd)

`~/Library/LaunchAgents/com.yatirimdefteri.web.plist` ve `...worker.plist` dosyalarını oluştur
(`KULLANICI` yerine kendi kullanıcı adını yaz, `pnpm` yolunu `which pnpm` ile kontrol et):

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.yatirimdefteri.worker</string>
  <key>WorkingDirectory</key><string>/Users/KULLANICI/yatirim-defteri</string>
  <key>ProgramArguments</key>
  <array><string>/opt/homebrew/bin/pnpm</string><string>worker</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>/Users/KULLANICI/yatirim-defteri/data/worker.log</string>
  <key>StandardErrorPath</key><string>/Users/KULLANICI/yatirim-defteri/data/worker.log</string>
</dict>
</plist>
```

Web için aynısı; `Label` → `com.yatirimdefteri.web`, argümanlar → `pnpm start -H 127.0.0.1 -p 3000`.

```bash
launchctl load ~/Library/LaunchAgents/com.yatirimdefteri.worker.plist
launchctl load ~/Library/LaunchAgents/com.yatirimdefteri.web.plist
```

`.env.local` Next.js tarafından okunur; worker için de aynı değişkenler gerekiyorsa plist'e
`EnvironmentVariables` ekle (yalnız `DATABASE_PATH` / `BACKUP_DIR` değiştirdiysen).

## 3. Telefondan erişim (Tailscale + HTTPS)

Uygulama yalnız 127.0.0.1'e bağlanır; dışarıya Tailscale açar. PWA için HTTPS gerekir:

```bash
tailscale serve --bg 3000
```

Telefonda (ikinizin de telefonu Tailscale ağına ekli olmalı) `https://<mac-adı>.<tailnet>.ts.net`
adresini aç, Safari'de **Paylaş → Ana Ekrana Ekle**.

### Telefona bildirim

Fiyat uyarıları, kural ve vade bildirimleri telefona Web Push ile gelir:

1. Telefonda uygulamayı **https://…ts.net** adresiyle aç ve Ana Ekrana Ekle (iPhone'da bildirim yalnız
   ana ekrandaki uygulamada çalışır, iOS 16.4+).
2. Ana ekrandaki simgeden aç → zil → **Telefona ve Mac'e bildirim** → **Bu cihazda aç** → izin ver.
3. **Deneme bildirimi gönder** ile dene. Hangi türlerin gideceği aynı yerden seçilir.

Bildirimleri worker gönderir (her dakika); uyarılar 2 dakikada bir denetlenir (`ALERT_EVERY_SEC`).

## 4. Yedek

Worker her gece 03:00'te (Mac kapalı ya da uykudaysa açılınca) `data/backups/portfolio-YYYY-MM-DD.db`
yazar: `VACUUM INTO` ile tutarlı kopya, ardından bütünlük denetimi. Son 30 gün ve son 12 ayın her
birinden bir yedek saklanır.

Sonra aynı dosya makine dışına kopyalanır: varsayılan olarak **iCloud Drive › Yatırım Defterim
Yedekleri** (son 14 gün + son 12 ayın birer yedeği). Kopya önce geçici adla yazılır, doğrulanır,
sonra asıl adına taşınır; iCloud yarım dosya eşitlemez. Kopya yazılamazsa yerel yedek yine geçerlidir
ve Bildirimler kutusuna "Yedek" bildirimi düşer. Durum `/yedekler` sayfasının üstünde görünür.

Ayarlar `.env.local`'da (worker da okur): `BACKUP_COPY_DIR` başka bir klasör (ör. ikinci bir harici
disk) ya da `kapali`; `BACKUP_COPY_KEEP_DAYS`, `BACKUP_COPY_KEEP_MONTHS`, `BACKUP_KEEP_DAYS`,
`BACKUP_KEEP_MONTHS`. Hemen denemek için: `pnpm db:backup`.

iCloud Drive içeriği Apple tarafında şifreli saklanır; anahtarı yalnız senin cihazlarında tutmak için
iCloud'da **Gelişmiş Veri Koruması**'nı aç. Kopyadan geri yüklemek için dosyayı `data/backups`'a
koy, `/yedekler`'de görünür.
