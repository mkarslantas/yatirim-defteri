# Yatırım Defteri

Ailenin (Ben · Eşim · Aile) ABD hisseleri, altın, mevduat ve fon birikimlerini izleyen kişisel uygulama.
Şartname: [`docs/SPEC.md`](docs/SPEC.md) · Yapım planı: [`docs/PLAN.md`](docs/PLAN.md) · Konsey kararları: [`docs/KARARLAR.md`](docs/KARARLAR.md)

## Kurulum

```bash
pnpm install
cp .env.example .env.local      # APP_PASSCODE ve SESSION_SECRET'ı doldur
pnpm db:seed                    # sahipler, hesap ve 40 işlem; tekrar çalıştırılabilir
pnpm dev                        # http://localhost:3000
```

## Komutlar

| Komut | Ne yapar |
|---|---|
| `pnpm test` | Hesap motoru ve §12 kabul testleri (Vitest) |
| `pnpm typecheck` / `pnpm lint` | Tip ve kod denetimi |
| `pnpm build` | Üretim derlemesi |
| `pnpm db:seed` | Seed'i içe aktarır (ikinci çalıştırma hiçbir şey değiştirmez) |
| `pnpm db:backup` | `VACUUM INTO` ile günlük yedek, bütünlük denetimi, 30 günden eskileri siler |
| `pnpm db:generate` | Şema değişince yeni SQL göçü üretir |

## Yapı

```
lib/engine   saf hesap fonksiyonları (FIFO, nakit, değerleme, mevduat, altın, kur, kapsam, dönem, risk)
lib/db       Drizzle şeması, bağlantı (WAL), yedekleme
lib/seed     seed okuma ve içe aktarma
config       eşikler (sağlık skoru …)
drizzle      SQL göçleri
tests        Vitest
```

Hesaplar Decimal ile yapılır; veritabanında para, adet ve oranlar ondalık metin olarak saklanır.
Veritabanı (`data/`) kişisel finansal veri içerir ve repoya girmez.
