# Yatırım Defteri

Ailenin (Ben · Eşim · Aile) ABD hisseleri, altın, mevduat ve fon birikimlerini izleyen kişisel uygulama.
Şartname: [`docs/SPEC.md`](docs/SPEC.md) · Yapım planı: [`docs/PLAN.md`](docs/PLAN.md) · Konsey kararları: [`docs/KARARLAR.md`](docs/KARARLAR.md)

## Kurulum

```bash
pnpm install
cp .env.example .env.local      # APP_PASSCODE ve SESSION_SECRET'ı doldur
pnpm db:seed                    # sahipler, hesap ve 40 işlem; tekrar çalıştırılabilir
pnpm prices:sync                # fiyatlar ve değer kayıtları (internet gerekir)
pnpm dev                        # http://localhost:3000 (geliştirme kipi)
pnpm hizli                      # günlük kullanım: derler, sonra hızlı kipte çalıştırır (sayfa geçişleri 3-5 kat hızlı)
```

Mac mini'de sürekli çalıştırma ve telefondan erişim: [`docs/KURULUM-MAC.md`](docs/KURULUM-MAC.md)

## Komutlar

| Komut | Ne yapar |
|---|---|
| `pnpm test` | Hesap motoru ve §12 kabul testleri (Vitest) |
| `pnpm typecheck` / `pnpm lint` | Tip ve kod denetimi |
| `pnpm build` | Üretim derlemesi |
| `pnpm db:seed` | Seed'i içe aktarır (ikinci çalıştırma hiçbir şey değiştirmez) |
| `pnpm db:backup` | Gece yedeğini şimdi çalıştırır: `VACUUM INTO`, bütünlük denetimi, döndürme (30 gün + 12 ay) ve iCloud Drive kopyası |
| `pnpm db:generate` | Şema değişince yeni SQL göçü üretir |
| `pnpm prices:sync` | Fiyat, kur ve kıyas serilerini eşitler, eksik değer kayıtlarını yazar |
| `pnpm prices:check-opening` | Sonradan eklenen açılış hisselerinin değerini (giriş fiyatı / kapanış) 9.696 $ ile karşılaştırır |
| `pnpm worker` | Zamanlanmış işler: günlük eşitleme + değer kaydı (16:15 NY), gece yedeği, 5 dakikada bir yeni Midas ekstresi |
| `pnpm import:midas "<klasör>"` | Midas ekstrelerini elle içe aktarır (`--kisiler es`, `--dene`) |
| `pnpm midas:otomatik` | Yeni Midas ekstrelerini bir kez tarar: İndirilenler'deki ekstreyi sahibine göre `midas/<Ad>/` klasörüne taşır, yeni olanları aktarır (`--dene`) |

## Yapı

```
lib/engine   saf hesap fonksiyonları (FIFO, nakit, değerleme, mevduat, altın, kur, kapsam, dönem, risk,
             takvim, değer kaydı)
lib/data     fiyat sağlayıcı arayüzü, Yahoo, kayıtlı veri (test), eşitleme
lib/db       Drizzle şeması, bağlantı (WAL), yedekleme, fiyat defteri
lib/seed     seed okuma ve içe aktarma
config       eşikler (sağlık skoru …)
drizzle      SQL göçleri
tests        Vitest
```

Hesaplar Decimal ile yapılır; veritabanında para, adet ve oranlar ondalık metin olarak saklanır.
Veritabanı (`data/`) kişisel finansal veri içerir ve repoya girmez.
