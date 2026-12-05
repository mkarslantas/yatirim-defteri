#!/bin/bash
# Mac açıldığında (oturum açılınca) uygulamayı ve zamanlanmış işleri kendiliğinden başlatır.
#   pnpm otomatik-baslat            kur / güncelle
#   pnpm otomatik-baslat --kaldir   kaldır
# İki launchd görevi yazar: web (pnpm dev, port 3000) ve worker (fiyat eşitleme, gece yedeği).
# Proje harici diskteyse disk bağlanana kadar bekler. Günlükler: data/web.log, data/worker.log
set -euo pipefail

[ "$(uname)" = "Darwin" ] || { echo "Bu betik yalnız macOS içindir."; exit 1; }
DIR="$(cd "$(dirname "$0")/.." && pwd)"
AGENTS="$HOME/Library/LaunchAgents"
DOMAIN="gui/$(id -u)"
LABELS=(com.yatirimdefteri.web com.yatirimdefteri.worker)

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

PNPM="$(command -v pnpm)" || { echo "pnpm bulunamadı."; exit 1; }
mkdir -p "$AGENTS" "$DIR/data"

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
    <string>until [ -f "$DIR/package.json" ]; do sleep 5; done; cd "$DIR" &amp;&amp; exec "$PNPM" $2 &gt;&gt; "$DIR/data/$3" 2&gt;&amp;1</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>$PATH</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>15</integer>
</dict>
</plist>
PLIST
}

write com.yatirimdefteri.web "dev" web.log
write com.yatirimdefteri.worker "worker" worker.log

stop
sleep 1
for l in "${LABELS[@]}"; do launchctl bootstrap "$DOMAIN" "$AGENTS/$l.plist"; done

echo "Kuruldu. Uygulama birkaç saniye içinde http://localhost:3000 adresinde açılır ve Mac her açıldığında kendiliğinden başlar."
echo "Artık elle 'pnpm dev' çalıştırma (aynı portu kullanır). Günlük: $DIR/data/web.log"
