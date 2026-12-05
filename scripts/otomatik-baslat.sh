#!/bin/bash
# Mac açıldığında (oturum açılınca) uygulamayı ve zamanlanmış işleri kendiliğinden başlatır.
#   pnpm otomatik-baslat            kur / güncelle
#   pnpm otomatik-baslat --kaldir   kaldır
#   pnpm guncelle                   yeni sürümü al (git pull) ve uygulamayı yeniden başlat
# İki launchd görevi yazar: web (pnpm hizli: derler, hızlı kipte çalıştırır, port 3000) ve worker
# (fiyat eşitleme, gece yedeği).
# Proje harici diskteyse disk bağlanana kadar bekler.
# Günlükler: ~/Library/Logs/yatirim-defteri/web.log ve worker.log (ev klasöründe: harici diske
# erişim izni olmasa bile hata buraya yazılır).
set -euo pipefail

[ "$(uname)" = "Darwin" ] || { echo "Bu betik yalnız macOS içindir."; exit 1; }
DIR="$(cd "$(dirname "$0")/.." && pwd)"
AGENTS="$HOME/Library/LaunchAgents"
DOMAIN="gui/$(id -u)"
LABELS=(com.yatirimdefteri.web com.yatirimdefteri.worker)
LOGS="$HOME/Library/Logs/yatirim-defteri"

stop() {
  for l in "${LABELS[@]}"; do
    launchctl bootout "$DOMAIN/$l" 2>/dev/null || true
  done
}

if [ "${1:-}" = "--kaldir" ]; then
  stop
  for l in "${LABELS[@]}"; do rm -f "$AGENTS/$l.plist"; done
  echo "Otomatik başlatma kaldırıldı."
  exit 0
fi

# Uygulama yanıt verene kadar bekler (açılışta derleme yapıldığı için birkaç dakika tanınır).
wait_up() {
  echo "Derleniyor ve başlıyor, bir iki dakika sürebilir..."
  for _ in $(seq 1 90); do
    sleep 2
    if curl -s -o /dev/null --max-time 2 http://localhost:3000; then return 0; fi
  done
  echo "UYARI: uygulama 3 dakikada yanıt vermedi. Günlüğün son satırları ($LOGS/web.log):"
  tail -n 20 "$LOGS/web.log" 2>/dev/null || echo "(günlük boş)"
  return 1
}

if [ "${1:-}" = "--yeniden" ]; then
  if launchctl print "$DOMAIN/com.yatirimdefteri.web" >/dev/null 2>&1; then
    launchctl kickstart -k "$DOMAIN/com.yatirimdefteri.web"
    launchctl kickstart -k "$DOMAIN/com.yatirimdefteri.worker" 2>/dev/null || true
    sleep 3
    wait_up && echo "Güncel sürüm çalışıyor: http://localhost:3000"
  else
    echo "Otomatik başlatma kurulu değil. Kurmak için: pnpm otomatik-baslat (ya da elle: pnpm hizli)"
  fi
  exit 0
fi

PNPM="$(command -v pnpm)" || { echo "pnpm bulunamadı."; exit 1; }
mkdir -p "$AGENTS" "$LOGS"

# $1 etiket, $2 pnpm komutu, $3 günlük dosyası
write() {
  cat > "$AGENTS/$1.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$1</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/sh</string>
    <string>-c</string>
    <string>echo "--- \$(date) başlıyor"; until [ -d "$DIR" ]; do sleep 5; done; cd "$DIR" &amp;&amp; exec "$PNPM" $2</string>
  </array>
  <key>StandardOutPath</key><string>$LOGS/$3</string>
  <key>StandardErrorPath</key><string>$LOGS/$3</string>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>$PATH</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>15</integer>
</dict>
</plist>
PLIST
}

write com.yatirimdefteri.web "hizli" web.log
write com.yatirimdefteri.worker "worker" worker.log

stop
sleep 1
# 3000 portunda elle açılmış bir uygulama (pnpm dev / pnpm hizli) varsa kapatılır: aynı portu iki
# uygulama kullanamaz, görev de başlayamayıp sürekli yeniden denerdi.
old="$(lsof -ti tcp:3000 2>/dev/null || true)"
if [ -n "$old" ]; then
  echo "3000 portunda çalışan eski uygulama kapatılıyor."
  kill $old 2>/dev/null || true
  sleep 2
fi
for l in "${LABELS[@]}"; do launchctl bootstrap "$DOMAIN" "$AGENTS/$l.plist"; done

echo "Kuruldu."
if wait_up; then
  echo "Çalışıyor: http://localhost:3000. Mac her açıldığında kendiliğinden, hızlı kipte başlar."
  echo "Artık elle 'pnpm dev' ya da 'pnpm hizli' çalıştırma (aynı portu kullanır)."
  echo "Yeni sürüm birleştirince: pnpm guncelle. Günlük: $LOGS/web.log"
else
  exit 1
fi
