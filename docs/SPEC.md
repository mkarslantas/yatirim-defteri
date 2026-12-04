# Yatırım Defteri — Uygulama Şartnamesi

> **Uygulama adı: Yatırım Defteri.** Bir ailenin (iki sahip) hisse, altın, mevduat ve para piyasası fonu birikimlerini ayrı ayrı ve birlikte izleyen kişisel uygulama.
>
> **Claude Code için:** Bu belgenin hisse modülü (§2–§9), kullanıcının üyesi olduğu bir portföy platformunun "Benim Alanım" modülünün 2 Aralık 2026'da canlı olarak incelenmesiyle hazırlandı. Çoklu sahip ve çoklu varlık yapısı (§3, §4.14–4.16, §9.15–9.18) kullanıcının kendi istekleridir. Amaç, **aynı işlevleri ailenin kendi uygulamasında** yeniden kurmak. Kaynak platformun içeriği (raporları, yorumları, markası, topluluk verisi) **kopyalanmayacak**. Yalnızca işlevler, hesap mantığı ve ekran akışları alınır. Ekrandaki sayılardan geriye doğru doğrulanmış formüller ✅ ile, kaynakta görünmeyip bizim karar verdiğimiz kısımlar **[VARSAYIM]** ile işaretli. Varsayımlar `config/` altında ayarlanabilir olmalı.

---

## 0. Özet

| | |
|---|---|
| Kullanıcılar | Bir hane, **tek ortak giriş**. İki **sahip** (Mustafa ve eşi; isimler ayarlardan değişir, ileride sahip eklenebilir). Her ekranda kapsam seçici: **Ben · Eşim · Aile**. |
| Varlıklar | ABD hisseleri (Nasdaq ağırlıklı) + opsiyonlar · **altın** (gram / ons) · **TL/döviz mevduat** · **para piyasası ve diğer TEFAS fonları** · nakit. |
| Para birimi | Her kayıt kendi para biriminde saklanır (USD, TRY). **Gösterim para birimi varsayılan TL**, tek tuşla USD. Getiri her iki bazda da hesaplanabilir. |
| Veri | Yahoo Finance (`yahoo-finance2` npm), sonra FMP'ye geçilebilir. Grafikler için TradingView widget. |
| Zekâ katmanı | Claude API. Sayılar **her zaman deterministik kodla** hesaplanır; model yalnızca anlatı, çeviri, sınıflandırma ve görüntüden okuma yapar. |
| Dil | Arayüz Türkçe, kod/identifier İngilizce. Sayı biçimi `tr-TR` (`156,67 $`, `%35,3`). |
| Barındırma | Kendi makinesi (Mac mini veya Debian sunucu) + Tailscale. PWA olarak telefona eklenebilir. |

### Kapsam dışı
- Kaynak platformun rapor metinleri, yatırım tezleri, "felsefe" içeriği, makro rejim yorumları.
- Topluluk Aynası (1.666 üyenin verisine dayanıyor; tek kullanıcıda anlamsız).
- Kaynak platformun "İletişim Merkezi"nin çok kanallı yapısı (yerine basit bildirim, bkz. §9.13).

---

## 1. Teknoloji yığını

- **Next.js 15+ (App Router, TypeScript, Server Actions)**, Turbopack.
- **Tailwind CSS v4**, yazı tipleri: **Geist** (metin) + `ui-monospace, "SF Mono", Menlo, Consolas, monospace` (tüm sayılar). Koyu tema varsayılan, `theme-color #0d1218`.
- **SQLite + Drizzle ORM** (`better-sqlite3`). Tek dosya veritabanı: `data/portfolio.db`. Postgres'e geçiş Drizzle ile kolay kalsın.
- **Grafikler:** Recharts (değer grafiği, donut, senaryo eğrisi). Hisse grafiği için TradingView "Advanced Chart" gömülü widget'ı.
- **Zamanlanmış işler:** `node-cron` uzun yaşayan süreç içinde (`pnpm worker`) veya launchd/systemd. Tüm zamanlar **America/New_York** takvimine göre hesaplanır, gösterim **Europe/Istanbul** (TSİ).
- **Claude:** `@anthropic-ai/sdk`. Model adı env'den: `ANTHROPIC_MODEL` (varsayılan `claude-sonnet-5-5`; görüntü okuma ve ağır analiz için `claude-opus-5-5` seçilebilir).
- **PWA:** `app/manifest.ts` + basit service worker (statik varlıklar için cache, API için network-first). Mobilde alt sekme çubuğu.
- **Doğrulama/kimlik:** Hane için **tek ortak giriş**. `APP_PASSCODE` env + imzalı httpOnly cookie. Kullanıcı hesabı/rol yok; "kim" sorusu giriş ile değil, kaydın bağlı olduğu **sahip/hesap** ile cevaplanır. Son seçilen kapsam (Ben/Eşim/Aile) ve para birimi cookie'de hatırlanır. Uygulama yalnız Tailscale ağından erişilebilir olmalı.
- **Test:** Vitest (hesap motoru için birim testleri zorunlu, bkz. §12).

```
/app            → sayfalar ve route handler'lar
/lib/engine     → saf hesap fonksiyonları (FIFO, performans, risk, trend, hedge…)  ← UI'dan bağımsız, %100 test
/lib/data       → PriceProvider arayüzü + yahoo.ts (+ fmp.ts sonra)
/lib/ai         → Claude çağrıları, prompt şablonları, JSON şemaları
/lib/db         → drizzle şema + sorgular
/worker         → zamanlanmış işler
/config         → eşikler (rules.default.ts), temalar, model ayarları
/seed           → transactions.csv, themes.json
```

---

## 2. Veri sağlayıcı katmanı

Tüm dış veri tek bir arayüzden geçer, böylece Yahoo → FMP geçişi tek dosya değişikliği olur.

```ts
interface PriceProvider {
  quotes(tickers: string[]): Promise<Quote[]>;            // last, prevClose, change%, marketState, time
  history(ticker: string, from: Date, interval: '1d'|'1wk'): Promise<Bar[]>; // OHLCV, adjusted
  profile(ticker: string): Promise<{ name; sector; industry; exchange }>;
  earnings(ticker: string): Promise<{ next?: Date; past: { date: Date; reactionPct?: number }[] }>;
  optionChain(ticker: string, expiry?: Date): Promise<OptionChain>; // strikes, bid, ask, last, iv, oi
  news(ticker: string, since: Date): Promise<NewsItem[]>;  // title, publisher, link, publishedAt
  fx(pair: 'USDTRY'): Promise<number>;
}
```

- **Yahoo eşlemeleri:** endeksler `^GSPC` (SPX), `^NDX`, `^IXIC`; volatilite `^VIX`, `^VXN` (Nasdaq-100 vol); kur `USDTRY=X`; hedge aracı `QQQ`; çip fonu `SMH`.
- **Önbellek:** quote 60 sn, günlük geçmiş gün sonuna kadar, profil 7 gün, opsiyon zinciri 15 dk, haber 30 dk. `cache` tablosu ya da bellek içi LRU + SQLite.
- **Hata durumu:** Sağlayıcı yanıt vermezse son bilinen fiyat gösterilir ve arayüzde "fiyatlar HH:MM itibarıyla (gecikmeli)" uyarısı çıkar. Kaynak sitede "FMP (UW yedek)" etiketi vardı; biz `PRICE_PROVIDER_PRIMARY` / `PRICE_PROVIDER_FALLBACK` env ile aynı yapıyı kurarız.
- **Rate limit:** Yahoo için toplu `quote` çağrısı (tek istekte tüm semboller), geçmiş veri için sıralı + 250 ms bekleme.

---

## 3. Veri modeli (Drizzle / SQLite)

**Temel ilke: Sahip → Hesap → Kayıt.** Her işlem, nakit hareketi, mevduat ve fon kaydı bir **hesaba** bağlıdır; hesap bir ya da iki **sahibe** aittir. Kapsamlar (Ben / Eşim / Aile) sorgu anında hesap filtresiyle kurulur; ayrı veri kopyası tutulmaz.

```ts
owners           id PK, name, short ('Ben'|'Eşim'…), color, sort
accounts         id PK, name ("Mustafa · Midas", "Eşim · Ziraat Vadeli", "Ortak · Altın Kasası"),
                 kind ('BROKER_US'|'BANK_DEPOSIT'|'GOLD'|'FUND'|'CASH'), currency ('USD'|'TRY'),
                 institution NULL, opened_at, closed_at NULL, archived BOOL
account_owners   account_id, owner_id, share REAL   // tek sahip → 1.0; ortak hesap → 0.5 + 0.5 (toplam 1.0 olmalı)
pockets          id TEXT PK ('P1'|'P2'|'P4'|'P5'), name, sort        // P1 Yatırım, P2 Moonshot, P4 Trade, P5 Opsiyon
transactions     id, account_id, date (YYYY-MM-DD), ticker, type ('OPEN'|'BUY'|'SELL'),
                 qty REAL, price REAL, fee REAL DEFAULT 0, pocket_id, note TEXT, created_at
                 // OPEN = "Bu hisse zaten portföyümde vardı (açılış)": nakitten DÜŞÜLMEZ, performansta kâr sayılmaz
                 // ticker evreni: ABD hisse/ETF ('NVDA'), altın ('XAU_GRAM' | 'XAU_OZ'), fon ('TEFAS:<KOD>')
option_trades    id, account_id, date, underlying, right ('C'|'P'), side ('BUY'|'SELL_WRITE'), strike, expiry,
                 contracts, premium (kontrat başı $), note, pocket_id DEFAULT 'P5'
cash_movements   id, account_id, date, type ('DEPOSIT'|'WITHDRAW'|'ADJUST'|'TRANSFER_IN'|'TRANSFER_OUT'),
                 amount, currency, transfer_group_id NULL, note
                 // ADJUST = "Nakit görünmüyor / yanlış → güncel bakiyeyi düzelt"
                 // TRANSFER_* = aile içi hesaplar arası para (ör. TL mevduattan aracı kuruma). Aile kapsamında dış akış SAYILMAZ,
                 //              kişi kapsamında sahipler farklıysa dış akış sayılır.
deposits         id, account_id, principal, currency, rate_annual (brüt, ör. 0.42), withholding_rate (stopaj, config'den),
                 day_count (365), start_date, maturity_date, auto_renew BOOL, status ('ACTIVE'|'MATURED'|'BROKEN'),
                 note
fund_prices      fund_code, date, price, source ('MANUAL'|'TEFAS')     PK(fund_code,date)
fx_rates         pair ('USDTRY'), date, rate                             PK(pair,date)
account_snapshots date, account_id, value_native, currency, cash_native,
                 net_external_flow_native, opening_added_native, created_at   PK(date,account_id)
benchmarks       date PK, spx_close, ndx_close, ixic_close, xau_usd, usdtry   // kapsamdan bağımsız kıyas serileri
price_bars       ticker, date, open, high, low, close, adj_close, volume   PK(ticker,date)
instruments      ticker PK, asset_class ('EQUITY'|'ETF'|'GOLD'|'FUND'), currency, name, sector, industry, exchange,
                 theme_id NULL, tag NULL
themes           id PK, label, color
rules            scope ('owner:<id>'|'family'), key, value REAL NULL, enabled BOOL   PK(scope,key)   // §9.7
decisions        id, owner_id, date, ticker, kind ('BUY'|'SELL'|'WATCH'), price_at_decision, reason,
                 measured_at NULL, price_after_30d NULL, outcome ('HIT'|'MISS'|'FLAT'|NULL)
exit_plans       owner_id, ticker, stop REAL NULL, target REAL NULL, note   PK(owner_id,ticker)  // emir göndermez
analyses         id, scope, created_at, health_score, payload_json, narrative_md, label  // Analiz arşivi (kapsam başına)
porttech_reports id, date, payload_json, narrative_json, html                         // Günlük teknik rapor
news_digests     id, date, payload_json
ai_usage         date, feature ('ask'|'analysis'|'vision'|'news'|'porttech'), count   // günlük kota
notifications    id, created_at, kind, title, body, read BOOL
watchlist        ticker PK, added_at
cache            key PK, value_json, expires_at
```

`daily_snapshots` tablosu yoktur; kapsam serileri `account_snapshots` + `account_owners.share` + `fx_rates` ile sorgu anında toplanır (§4.16). Performans için gerekirse `scope_snapshots` adında **türetilmiş** bir önbellek tablosu tutulabilir; kaynak gerçeği her zaman hesap düzeyidir.

**İlk kurulum (seed):** `seed/owners.json` (iki sahip, iki örnek hesap), `seed/transactions.csv` (Mustafa'nın 40 gerçek işlemi, kaynak sitedeki defterden aktarıldı; hepsi `mustafa-us-broker` hesabına) ve `seed/themes.json`. Eşin hesapları ilk açılışta boş gelir ve "Hesap ekle" sihirbazıyla doldurulur. Seed sonrası Mustafa'nın aracı kurum hesabında nakit bakiyesi **20 $** olmalı. Bunun için seed script'i sonunda bir `ADJUST` hareketi ekler (bkz. §4.2). Kayıt başlangıç tarihi `2026-08-29` (kaynak sitede "Kayıt başlangıcı 31 Ağu 2026, 220.786 $" görünüyor; ilk snapshot'ı 31 Ağu kapanışıyla oluştur).

---

## 4. Hesap motoru (deterministik, `lib/engine`)

Kural: **Bu bölümdeki hiçbir hesap LLM'e yaptırılmaz.** Her fonksiyon saf (girdi → çıktı) ve birim testli.

### 4.1 Lot takibi — FIFO, cep başına ✅
- Her `(account, pocket, ticker)` için açık lot kuyruğu tutulur; **iki sahibin lotları asla karışmaz**. Altın ve fon alım-satımları da aynı FIFO motorundan geçer (birim: gram / ons / pay). `OPEN` ve `BUY` kuyruğun sonuna lot ekler (`qty`, `price`, `date`).
- `SELL` en eski lottan başlayarak tüketir. Kısmi lot tüketimi desteklenir. Kesirli adet (ör. `33.484117333`) desteklenir; karşılaştırmalarda `EPS = 1e-6`.
- **Gerçekleşen K/Z** (satış başına) = Σ (satış fiyatı − eşleşen lot fiyatı) × eşleşen adet − ücret.
- Satılan adet açık lotlardan fazlaysa işlem reddedilir ("elinde X adet var").
- **Ortalama maliyet** = kalan lotların ağırlıklı ortalaması.
- Doğrulama örnekleri (kaynak sitedeki değerler, test olarak yazılmalı): §12.

### 4.2 Nakit ✅
- Nakit **hesap başına tek havuz**dur, ceplere bölünmez; her hesabın nakdi kendi para birimindedir.
- `cash = Σ DEPOSIT − Σ WITHDRAW − Σ BUY(qty×price+fee) + Σ SELL(qty×price−fee) − opsiyon prim ödemeleri + opsiyon prim gelirleri + ADJUST farkları`.
- `OPEN` nakde dokunmaz ("parasını katılmadan önce ödedin").
- **[VARSAYIM]** Nakit yetersizken `BUY` girilirse engelleme; formda uyarı göster ve "eksik tutarı para yatırma olarak kaydet" seçeneği sun (önerilen varsayılan: açık).

### 4.3 Değerleme ✅
- `positionValue = qty × livePrice`
- `equityValue = Σ positionValue`
- `optionValue = Σ contracts × 100 × mark × (long ? +1 : −1)` (mark = (bid+ask)/2, yoksa last)
- `totalValue = equityValue + optionValue + cash`
- **Bugün** = Σ qty × (livePrice − prevClose), **yalnız hisse** (opsiyonun günlük değişimi ölçülmez). Yüzde = bugün / dünkü toplam.
- **Dünkü değer (türetilmiş)** = Σ qty × prevClose + optionValue(dün) + cash. Gün içinde alınan hissenin dünkü değeri işlem fiyatıyla alınır.
- **Anlık (gerçekleşmemiş) K/Z** = Σ (livePrice − avgCost) × qty. Yüzde = / maliyet.

### 4.4 Dönem performansı ✅
Dönemler: **Hafta (son 5 işlem günü)**, **MTD**, **Son 1 ay (30 takvim günü)**, **YTD**, **Kayıttan beri (All)**, ayrıca grafik için **1H, MTD, 1A, 3A, YTD, All**.

```
kâr(dönem)  = V_bugün − V_başlangıç − NetDışAkış(dönem) − AçılışEklenen(dönem)
yüzde       = kâr / (V_başlangıç + max(0, NetDışAkış) + AçılışEklenen)
```
- `V_başlangıç` = dönemin başlangıcından önceki son kapsam değeri (§4.16).
- Tüm terimler **seçili gösterim para biriminde** ve her günün kendi kuruyla çevrilmiş değerlerle hesaplanır (§4.14).
- Kıyas satırı varlık karışımına göre değişir: yalnız hisse içeren kapsamda SPX/NDX/IXIC; karışık kapsamda ek olarak **USD/TRY**, **gram altın** ve (TL gösterimde) **TÜFE** [VARSAYIM: TÜFE aylık, elle ya da TÜİK'ten girilir].
- `AçılışEklenen` = dönem içinde `OPEN` ile girilen hisselerin giriş günündeki değeri. Kaynak doğrulaması: Kayıttan beri −47.975 $ ve baz 220.786 $ + 9.696 $ açılış = 230.482 $ → **−%20,82** ✅ (sadece 220.786'ya bölünseydi −%21,73 çıkardı).
- Kartın altında bilgi notu: "ℹ dönemde +X $ değerinde hisseyi 'zaten vardı' diye ekledin — kâra sayılmadı".
- Her dönem kartında **SPX, NDX, IXIC** aynı pencerede kapanıştan kapanışa yüzde değişimi.
- Kayıt yıl içinde açıldıysa YTD ve "Kayıttan beri" aynı dönemi ölçer; bu durumda tek kart göster ve "Kaydın yıl içinde açıldığı için bu iki kutu aynı dönemi ölçüyor" notunu ekle. (Kaynak sitede iki kutu kopya görünüyordu; biz tekleştiriyoruz.)
- **ATH'den uzaklık** = V_bugün / max(snapshot.total_value) − 1 (ATH tarihiyle).

### 4.5 Günlük değer kaydı (snapshot) ✅
- Her işlem günü kapanıştan **15 dk sonra** (16:15 America/New_York; TSİ'de kışın 00:15, yazın 23:15) **her hesap için** bir `account_snapshots` satırı ve o günün `fx_rates`/`benchmarks` satırı yazılır. TL hesapları (mevduat, fon, altın) için de aynı anda kayıt alınır; fon fiyatı o gün yoksa son bilinen fiyat kullanılır ve "fiyat eski" bayrağı konur. Kaynak site sabit "23:15 TSİ" kullanıyordu; kış saatinde bu kapanıştan önce düşer, biz NY saatine bağlıyoruz.
- Geçmiş işlem girildiğinde (geri tarihli) snapshot'lar o tarihten itibaren **yeniden hesaplanır** (`price_bars` kapanışlarıyla).
- Tatiller: Yahoo `marketState` + statik NYSE tatil listesi (`config/nyse-holidays.ts`).

### 4.6 Dağılım ✅
- **Strateji görünümü:** cep bazında pozisyon değeri, nakit (havuz satırı ayrı), toplam ve yüzde. Tablo + donut.
- **Tema görünümü:** `themes` eşlemesine göre; eşlenmeyenler "Temasız", nakit ayrı dilim.
- **Sektör:** `instruments.sector` (Yahoo profili, `sector_overrides` ile ezilebilir; SMH gibi ETF'ler için override şart).
- Dağılım yüzdeleri **nakit dahil toplam** üzerinden.

### 4.7 Risk ölçüleri
| Ölçü | Tanım | Durum |
|---|---|---|
| En büyük pozisyon payı | max(positionValue)/totalValue | ✅ |
| En büyük sektör payı | max(Σ sektör)/totalValue | ✅ |
| En büyük 3 | ilk 3 pozisyonun payı toplamı | ✅ |
| Etkin hisse sayısı (effN) | 1 / Σ wᵢ² (wᵢ = hisse ağırlığı, yalnız hisse tarafı) | ✅ ("15 pozisyon ama fiilen 4,5") |
| Ağırlıklı beta (Kişisel analiz) | Hisse portföyünün günlük getirisi ile **^NDX** günlük getirisinin regresyon eğimi, **son 120 işlem günü**. Portföy getirisi bugünkü ağırlıklarla geriye doğru kurulur (sabit ağırlık). | ✅ |
| Beta (Koruma sayfası) | Aynı yöntem, **son 6 ay (~126 gün)**, **QQQ**'ya göre; R² "uyum %86" olarak gösterilir | ✅ |
| Oynaklık | Son 60 işlem günü günlük getirilerin std'si × √252 | ✅ |
| Tipik gün stresi | totalValue × (VIX/100)/√252 × beta  → "±3.676 $" | ✅ (234.261 × 16,1 → 3.683) |
| Sert gün senaryosu | totalValue × 0,02 × beta (piyasa −%2 varsayımı) | ✅ |
| Bilanço penceresi | Önümüzdeki 14 günde bilançosu olan pozisyonların payı | ✅ (simülatörde) |
| 52 hafta zirvesinden uzaklık | close / max(high, 252g) − 1; **geri dönüş ihtiyacı** = 1/(1+d) − 1 | ✅ |
| TL karşılığı | gün içi yüzde + USDTRY | ✅ |

### 4.8 Sağlık skoru (0–100) ✅ + [VARSAYIM]
`skor = 100 − Σ kesinti`, alt sınır 0. Üç bant ölçülür: **tek pozisyon yoğunluğu, sektör yoğunluğu, beta**.

| Bant | Yeşil (0) | Sarı | Kırmızı (−20) ✅ |
|---|---|---|---|
| Tek pozisyon | ≤ %10 | %10–20 → −10 [VARSAYIM] | > %20 |
| Sektör | ≤ %30 | %30–50 → −10 [VARSAYIM] | > %50 |
| Beta (NDX) | ≤ 1,10 | 1,10–1,30 → −10 [VARSAYIM] | > 1,30 |

Kaynakta görülen: NVDA %40,4 → −20, Technology %53,7 → −20, beta 1,55 → −20, skor **40**. Eşikler `config/health.ts`'de. Kullanıcı Kurallarım'da sınır koyduysa (§9.7) o sınırlar ayrıca "kural ihlali" olarak gösterilir, skoru değiştirmez.

### 4.9 Trend puanı (0–100) — **bizim formülümüz**
Kaynak platformun "TrendCheck" motoru kapalı. Aynı girdilerle açık bir formül kuruyoruz; ağırlıklar `config/trend.ts`'de.

| Bileşen | Puan |
|---|---|
| close > SMA20 | 10 |
| close > SMA50 | 15 |
| close > SMA200 | 15 |
| SMA50 > SMA200 | 10 |
| SMA50 eğimi (son 10 gün) > 0 | 10 |
| SMA200 eğimi (son 20 gün) > 0 | 10 |
| RSI(14): 50–70 → 10, 40–50 veya 70–80 → 5, diğer → 0 | 10 |
| 52 hafta zirvesine uzaklık ≤ %10 → 10, ≤ %20 → 5 | 10 |
| Hacim: son 20 günde yükseliş günleri hacmi / düşüş günleri hacmi > 1 → 10 ("dağıtım" < 0,8 → 0, arası 5) | 10 |

**Etiketler (Porttech ölçeği):** ≥ 85 **Güçlü**, 65–84 **Sağlıklı**, 40–64 **Kırılgan**, < 40 **Bitti**. Ok simgeleri: ≥85 ↑, 60–84 ↗, 40–59 →, <40 ↓.
Yeterli geçmiş yoksa (ör. yeni halka arz, < 200 gün) eksik bileşenler ölçeklenir ve kartta "200 günlük doğrulanamadı" yazılır.

### 4.10 Weinstein evresi
Haftalık kapanış, **SMA30 (hafta)**, eğim = son 4 haftadaki yüzde değişim.
- **Evre 2 (yükseliş):** fiyat > SMA30 ve eğim > +%0,5
- **Evre 4 (düşüş):** fiyat < SMA30 ve eğim < −%0,5
- **Evre 1 (taban):** |eğim| ≤ %0,5 ve önceki 26 haftada Evre 4 görülmüş
- **Evre 3 (tepe):** |eğim| ≤ %0,5 ve önceki 26 haftada Evre 2 görülmüş
- < 34 hafta veri → boş ("—").
[VARSAYIM] eşikler `config/trend.ts`.

### 4.11 Çıkış fiyatı, destek/direnç, pivotlar
- **Çıkış fiyatı = son belirgin dip (swing low):** son 60 seansta, iki yanındaki 2'şer barın en düşüğünden daha düşük `low`, ve güncel fiyatın altında olan en yakın tarihli dip. Gösterim: `124,50 $ (−%20,5) · son swing dibi (20 Kas)`. Uzaklık = çıkış/fiyat − 1.
- **Direnç:** aynı yöntemle son 60 seanstaki, fiyatın üstündeki en yakın swing high; yoksa 52 hafta zirvesi.
- **Klasik pivot (günlük):** P = (H+L+C)/3, R1 = 2P−L, S1 = 2P−H, R2 = P+(H−L), S2 = P−(H−L). Pozisyon kartında "pivot rayı" olarak.
- **4 hafta değişimi** ±%15'i geçerse satırda rozet: "4 haftada −%19".

### 4.12 Bilanço tepki istatistiği
Son 4 bilanço için: bilanço sonrası ilk seansın kapanışının bir önceki kapanışa göre değişimi. Gösterim: `ort ±%8,1 · 4 ölçüm (2↑/2↓) · en sert +%15,7`. 2'den az ölçüm varsa istatistik yazılmaz.

### 4.13 Rejim / piyasa havası (sadeleştirilmiş, bizim)
Kaynak platformun "rejim" yorumu taşınmaz. Yerine basit, açık bir gösterge:
- VIX seviyesi ve 1 yıllık yüzdelik sırası, VXN yüzdelik sırası ("sigorta fiyat sırası 0–100").
- SPX'in SMA50/SMA200'e göre konumu.
- Etiket: `Sakin` (VIX<15), `Normal` (15–20), `Gergin` (20–28), `Stres` (>28) [VARSAYIM].

### 4.14 Para birimi
- Her değer **doğduğu para biriminde** saklanır (hisse USD, mevduat/fon TRY, altın hesabın para birimine göre).
- Çevirme yalnız gösterimde ve toplamada yapılır: `toDisplay(amount, currency, date)` → `fx_rates`'ten o günün USDTRY kuru (canlı ekranda canlı kur, geçmiş seride günün kapanış kuru).
- Kur kaynağı: Yahoo `USDTRY=X`. Hafta sonu/tatil için son işlem gününün kuru.
- **İki getiri bakışı:** TL bazında ve USD bazında. Kartlarda seçili birim büyük, diğeri küçük satırda: "TL: +%18,4 · USD: +%3,1". TL gösterimde ayrıca **reel getiri** (TÜFE'den arındırılmış) [VARSAYIM: TÜFE girilmişse].
- Hisse modülünün kendi ekranları (Porttech, Koruma, İşlem Öncesi Kontrol, Simülatör) **USD'de kalır**; yalnız toplamlar ve aile görünümü gösterim birimine çevrilir.

### 4.15 Varlık sınıflarına göre değerleme
| Sınıf | Birim | Fiyat kaynağı | Değer |
|---|---|---|---|
| ABD hisse/ETF | adet | Yahoo quote | §4.3 |
| Opsiyon | kontrat | Yahoo zincir (mark) | §4.3 |
| Altın (ons, USD) | ons | Yahoo `GC=F` (vadeli; spot yerine kabul edilebilir yaklaşım) [VARSAYIM] | adet × fiyat |
| Altın (gram, TRY) | gram | `GC=F × USDTRY / 31,1035` | gram × gram fiyatı. Ayarlarda **"makas düzeltmesi %"** (fiziki/banka satış farkı) [VARSAYIM, varsayılan %0] |
| Mevduat | TRY/USD anapara | — (hesaplanır) | aşağıda |
| TEFAS fonu (para piyasası vb.) | pay | `fund_prices` (elle giriş; isteğe bağlı TEFAS çekici) | pay × son fiyat; fiyat 3 iş gününden eskiyse uyarı |
| Nakit | — | — | bakiye |

**Mevduat hesabı:**
```
gün            = min(bugün, vade) − başlangıç
brüt_faiz      = anapara × oran × gün / 365
net_faiz       = brüt_faiz × (1 − stopaj_oranı)
güncel_değer   = anapara + net_faiz                      (vadeye kadar tahakkuk eden net faiz)
vade_sonu_net  = anapara × (1 + oran × vade_günü/365 × (1 − stopaj))
```
- Stopaj oranı vadeye ve döneme göre değişir; **sabit kodlanmaz**, mevduat girilirken alanda düzenlenebilir varsayılan olarak `config/tax.ts`'den gelir.
- Vade dolunca: `auto_renew` açıksa yeni dönem aynı oranla açılır ve kullanıcıya "oranı güncelle" bildirimi gider; kapalıysa net tutar hesabın nakdine geçer ve `status = MATURED`.
- Bozdurma (`BROKEN`): kullanıcı tarih ve alınan tutarı girer; fark faiz kaybı olarak kaydedilir.
- Mevduat getirisi dönem performansına "tahakkuk eden faiz" olarak girer, dış akış sayılmaz.

**Fon (para piyasası) hesabı:** alım/satım `transactions` ile (ticker `TEFAS:<KOD>`, adet = pay, fiyat = birim fiyat). FIFO aynı. Gerçekleşen kazanç fon satışında oluşur. Fon kodu girildiğinde ad, tür ve (varsa) son fiyat TEFAS'tan okunur; çekici başarısız olursa elle giriş istenir. TEFAS'ın resmi API'si yoktur; çekici `lib/data/tefas.ts` içinde izole ve kapatılabilir olmalı.

### 4.16 Kapsamlar: Ben · Eşim · Aile
- Bir kapsam = hesap kümesi + pay. `owner:X` kapsamı, X'in sahibi olduğu hesapları `share` oranında içerir (ortak %50 hesap → değerin yarısı). `family` kapsamı tüm hesapları %100 içerir.
- **Toplama:** `V_kapsam(t) = Σ_hesap share × toDisplay(V_hesap(t), para_birimi, t)`. Dış akış ve açılış eklenen değer de aynı şekilde toplanır.
- **Aile içi transferler** (`TRANSFER_IN/OUT` aynı `transfer_group_id` ile): aile kapsamında birbirini götürür, dış akış sayılmaz. Kişi kapsamında, iki uçtaki hesapların sahipleri farklıysa dış akış sayılır.
- **Risk ölçüleri** (beta, effN, yoğunlaşma, sağlık skoru, Porttech) kapsamın **hisse tarafındaki birleşik pozisyonlar** üzerinden hesaplanır: aile kapsamında iki kişide de NVDA varsa adetler toplanır. Bu, ayrı bakınca görünmeyen aile yoğunlaşmasını yakalar.
- **Varlık dağılımı** (yeni): Hisse · Altın · Mevduat · Fon · Nakit; kapsam ve gösterim biriminde.
- **Gerçekleşen K/Z ve vergi dökümü** her zaman **kişi bazında** (hesap düzeyi FIFO, pay oranıyla). Aile kapsamında yalnız toplam gösterilir; ayrıntı kişiye tıklanınca açılır.
- Kurallar: `owner:X` kuralları yalnız o kişinin kapsamında, `family` kuralları aile kapsamında denetlenir.

---

## 5. Zamanlanmış işler (`/worker`)

| Zaman (NY) | İş |
|---|---|
| Seans içinde, istemci tarafı | Sayfa açıkken her **60 sn** quote yenile ("Canlı · 21:28 · sonraki ~21:30") |
| 16:15 işlem günleri | Snapshot (§4.5), günlük bar indir, karar günlüğü ölçümleri (§9.8), kural ihlali kontrolü |
| 00:00 (ertesi gün, NY) | `ai_usage` sıfırla |
| 23:00 (TSİ 07:00 civarı) | Porttech günlük raporu (§9.10) + PortNews özeti (§9.11) üret, bildirim gönder |
| Saatlik, seans içinde | Sert hareket uyarısı (|günlük| ≥ %5 [VARSAYIM]), stop kırılımı (exit_plans.stop) |
| Pazartesi 08:00 | Haftalık bilanço takvimi bildirimi |
| Her gün 18:30 TSİ | USDTRY kapanışı, gram altın, fon fiyatları (TEFAS çekici açıksa), mevduat tahakkuku ve vade kontrolü (vadesi 3 gün içinde dolanlar için bildirim) |

---

## 6. API / Server Actions

Tüm okuma uçları `?scope=owner:<id>|family` ve `?ccy=TRY|USD` parametrelerini alır (yoksa cookie'deki seçim). Yazma uçları `account_id` ister.

```
GET  /api/portfolio            → özet: değerler, dönemler, dağılım, pozisyonlar (tek çağrıda dashboard)
GET/POST/PATCH /api/owners     · GET/POST/PATCH /api/accounts (+ sahip payları)
GET/POST/PATCH /api/deposits   · POST /api/deposits/:id/mature | /break
GET/POST /api/funds/prices     → fon fiyatı elle giriş / TEFAS'tan güncelle
POST /api/transfers            → aile içi transfer (iki bacak, tek transfer_group_id)
GET  /api/tax/realized?owner=…&year=2026 → kişi bazlı gerçekleşen kazanç dökümü (CSV indir)
GET  /api/quotes?t=NVDA,MU     → canlı fiyatlar (60 sn cache)
GET  /api/history?range=YTD    → snapshot serisi + endeks serileri
POST /api/transactions         → ekle (zod doğrulama) · PATCH/DELETE /api/transactions/:id
POST /api/transactions/import  → CSV veya görüntü (vision) → önizleme JSON (kaydetmez)
POST /api/transactions/import/commit
POST /api/cash                 → DEPOSIT/WITHDRAW/ADJUST
POST /api/simulate             → §9.6 (hiçbir şey kaydetmez)
POST /api/precheck             → §9.12 (hiçbir şey kaydetmez)
GET  /api/hedge?coverage=0.5&threshold=0.025&pay=premium&expiry=…  → §9.9
GET/PUT /api/rules
GET/POST/DELETE /api/decisions
POST /api/analysis/run         → §9.5 (günde 2 [VARSAYIM])
POST /api/ask                  → §9.5 sohbet (günde 5)
GET  /api/porttech?date=…      · POST /api/porttech/run
GET  /api/news?date=…
GET  /api/closed               → §9.4
POST /api/reset                → "Her şeyi silip baştan başla" (çift onay)
```
Tüm tutarlar sunucuda hesaplanır; istemci yalnız biçimlendirir.

---

## 7. Claude entegrasyonu (`lib/ai`)

**Altın kural:** Model sayı üretmez. Sunucu, hesaplanmış bir JSON'u modele verir; model yalnız **açıklayan metin** yazar ve çıktı bir JSON şemasına uymak zorundadır. Yanıttaki her sayı girdide geçmeli; geçmeyen sayı varsa yanıt reddedilip bir kez yeniden denenir (basit regex doğrulayıcı `lib/ai/validateNumbers.ts`).

| Özellik | Girdi | Çıktı şeması | Kota |
|---|---|---|---|
| Kişisel analiz anlatısı | §9.5 payload | `{ headline, sections: { key, verdict, body }[], followUps: { q, then }[] }` | 2/gün |
| Portföyüne sor | son analiz payload + soru + son 6 mesaj | `{ answer }` | 5/gün |
| Porttech hisse anlatısı | hisse teknik metrikleri | `{ oneLiner, detail }` (≤ 2 cümle detay) | günlük toplu |
| PortNews sınıflandırma | başlık, yayıncı, tarih, ticker, kısa özet varsa | `{ titleTr, tone: 'bullish'|'bearish'|'mixed', impact: 'high'|'mid'|'low', whyItMatters, tags[] }` + ticker başına `{ soWhat }` | günlük toplu |
| Görüntüden işlem okuma | aracı kurum ekran görüntüsü | `{ rows: { ticker, side, qty, price, date? }[], confidence }` → kullanıcı onay tablosu | — |

**Sistem talimatı ilkeleri (tüm özellikler):** Türkçe, sade, eğitim tonu; "al/sat" tavsiyesi yok, koşullu dil ("…olursa"); verilen sayılar dışında sayı yok; haber makalelerinden alıntı/kopya yok, yalnız kendi cümlesiyle özet; her yanıtın sonuna tavsiye olmadığına dair not arayüz tarafından eklenir (modele yazdırılmaz).

Yanıtlar `analyses`, `porttech_reports`, `news_digests` tablolarında saklanır ve tarih seçiciyle geçmişe dönülebilir.

---

## 8. Arayüz düzeni ve tasarım

- **Üst çubuk (her sayfada):** uygulama adı **Yatırım Defteri** · **kapsam seçici** `Ben | Eşim | Aile` (bölümlü düğme; her sahibin rengi var, aile görünümünde grafikler sahip renklerine bölünebilir) · **para birimi anahtarı** `₺ | $`. Kapsam değişince sayfa yeniden yüklenmeden veriler yenilenir.
- **Masaüstü:** solda daraltılabilir kenar çubuğu (arama kutusu, ⌘K), menü: **Genel Bakış** · Hisse Portföyü · Porttech · Koruma · Haberler · İşlemler · İşlem Öncesi Kontrol · Kapananlar · Analizler · **Altın** · **Mevduat** · **Fonlar** · **Hesaplar** · **Vergi dökümü**. Üstte ince bir kayan şerit: endeksler + portföydeki hisselerin günlük % değişimi.
- **Mobil (PWA):** alt sekme çubuğu (Genel · Hisse · Porttech · Haberler · Diğer), kapsam seçici üst çubukta kompakt hâlde, güvenli alan boşlukları (`env(safe-area-inset-bottom)`), sağ altta yüzen "İşlem ekle" düğmesi.
- **Renkler [VARSAYIM, kaynağa yakın]:** zemin `#0d1218`, kart `#141b23`, kenar `#1f2a36`, metin `#e6edf3`, ikincil `#8b98a5`, pozitif `#22c55e`, negatif `#ef4444`, uyarı `#f5b14c`, vurgu mor `#a78bfa`. Risk şeridi: Kritik kırmızı, İzle sarı, Sağlıklı yeşil, Veri yok gri.
- **Kart başlıkları** küçük büyük harf etiket (`TOPLAM PORTFÖY`), altında büyük monospace sayı.
- **Her kartın sonunda "Sonuç" satırı** (🔴/🟡/🟢 + tek cümle) ve isteğe bağlı açılır "🎓 Kolay anlatım" kutusu. Bu, kaynak sitenin en güçlü UX deseni; tüm sayfalarda kullan.
- **"Nasıl hesaplanır?"** açılır kutusu: her sayfanın altında o sayfadaki her sayının formülü (bu belgedeki §4 tanımlarından üretilir).
- **Sayfa altı sorumluluk notu** (kendi metnimiz): "Bu uygulama kişisel kayıt ve eğitim aracıdır; yatırım danışmanlığı değildir. Hesaplar girilen işlemlere ve gecikmeli olabilecek piyasa verisine dayanır."
- Erişilebilirlik: renk tek başına anlam taşımasın; her rozetin metni olsun.

---

## 9. Ekranlar

### 9.0 Genel Bakış (`/`) — yeni, tüm varlıklar
Seçili kapsam ve para biriminde ailenin tüm birikimi:
1. **Toplam birikim** (büyük sayı) + bugün değişim + diğer para birimindeki karşılığı.
2. **Varlık dağılımı** donutu: Hisse · Altın · Mevduat · Fon · Nakit (tutar, %). Aile kapsamında altında **sahip çubuğu**: "Ben %62 · Eşim %38".
3. **Dönem kartları** (MTD, YTD, Kayıttan beri): TL ve USD getirisi, kıyas satırı (USD/TRY, gram altın, NDX; TÜFE girilmişse reel getiri).
4. **Değer grafiği:** yığılmış alan grafik, varlık sınıflarına (ya da aile kapsamında sahiplere) göre katmanlı.
5. **Yaklaşanlar:** vadesi gelen mevduatlar, portföydeki bilançolar, kural ihlalleri, eski fon fiyatları.
6. **Hesaplar listesi:** her hesap, sahibi, para birimi, değeri, son güncelleme; tıklayınca ilgili sayfa.

### 9.1 Hisse Portföyü (`/hisse-portfoy`)
Kaynak platformun "Alanım" sayfasının karşılığı; yalnız ABD aracı kurum hesapları (`BROKER_US`) üzerinden, seçili kapsamda. Aile kapsamında pozisyon tablosunda "Sahip" sütunu (Ben/Eşim/ikisi) ve satırda sahiplere göre adet dağılımı açılır.
Yukarıdan aşağı:
1. **Selam kartı:** "İyi akşamlar · 2 Aralık Çarşamba · piyasa açık — kapanışa 2s 31dk". Altında "BUGÜN SENİN İÇİN": sert hareket eden hisse sayısı, bugün analiz çalıştırıldı mı, bu hafta bilançosu olan hisseler.
2. **Eylem çubuğu:** ➕ İşlem Ekle · 📷 Görüntüden ekle · 💵 Nakit İşlemi · 🧮 Simülatör · 📏 Kurallarım · ⇄ İşlemlerim (N) · ⦿ Analiz · 💬 Portföyüne sor · 🔔 Bildirimler (rozet).
3. **Seans şeridi:** `● SEANS AÇIK · Fiyatların saati 21:28 · Yahoo` · "Sayfa açıkken dakikada bir yenilenir".
4. **Performans ızgarası:** büyük TOPLAM PORTFÖY + BUGÜN kutusu (hisse/opsiyon ayrımı, endeksler), alt satır "Hisse · Opsiyon · Nakit · Kayıt başlangıcı · Dünkü değer"; sağda Hafta, MTD, Son 1 ay, Kayıttan beri kartları (§4.4).
5. **Dağılım** (Strateji ⇄ Tema anahtarı, donut + tablo) ve **Toplam Portföy Performansı** (1H/MTD/1A/3A/YTD/All; ŞİMDİ, KAYIT BAŞLANGICI, SEÇİLİ DÖNEM K/Z, ATH'DEN UZAKLIK; çizgi grafik, "baz" ve "ATH" kesikli yatay çizgiler).
6. **Son İşlemler** (açılır): işlem sayısı, alım/satış adedi, alım hacmi, satış hacmi, gerçekleşen K/Z.
7. **Cep tabloları** (P1, P2, P4, P5 ayrı açılır bölümler): canlı saat ve "sonraki ~21:30", pozisyon sayısı, toplam değer, pay. **Sütun seçici** (⚙ Sütunları Özelleştir, seçim localStorage'da): Trend, Weinstein, Lot, Ort. Maliyet, Yatırım (maliyet toplamı, varsayılan kapalı), Bugünkü Fiyat, Poz. Değeri, Günlük K/Z $, Günlük %, K/Z %. Satırın solunda **risk şeridi** rengi, ticker yanında `⚠ N` uyarı rozeti (tıklayınca uyarı listesi). Her satırda "defter" düğmesi → o hissenin tüm işlemleri ve kısmi satışları.
8. **Gösterge açıklamaları** kutusu ve **Nasıl hesaplanır?**
9. Alt ızgara: 🔍 Kişisel analiz kartı (son skor, son 6 skorun mini serisi, beta, "Bugünkü analizi çalıştır", "Geçmiş analizler") · 💬 Portföyüne sor · 📌 Bugün senin için (Porttech ve haberlerden hisselerine dair 3–4 madde + kısa yollar) · 🧮 Karar Simülatörü · Portföy durum kartı (en büyük hisse, en büyük sektör, nakit, beta, en kötü ve en iyi pozisyon) + "Kurallarımı koy" · 🧭 Karar Günlüğü · 🔔 Takip listesi.

**Risk şeridi kuralı:** Kritik = en az bir kritik uyarı (stop kırıldı, trend < 20 ve ağırlık > %10, kural ihlali); İzle = herhangi bir uyarı veya trend < 40; Sağlıklı = uyarı yok; Veri yok = trend hesaplanamadı. [VARSAYIM: kritik tanımı]

### 9.2 İşlem Ekle (modal)
- Sekmeler: **+ Alış · − Satış · ◈ Opsiyon**.
- Hisse: sembol (otomatik tamamlama, Yahoo arama), fiyat alanına canlı fiyat önerisi.
- **Cep:** P1 Yatırım · P2 Moonshot · P4 Trade (opsiyonlar otomatik P5).
- **☐ Bu hisse zaten portföyümde vardı (açılış)** (yalnız Alış'ta): açıklama "Nakit bakiyenden düşülmez; performansta kâr sayılmaz. İlk kez mevcut portföyünü giriyorsan işaretle."
- Adet (kesirli), Fiyat ($), Tarih (varsayılan bugün, geçmiş tarih serbest), **Neden? (isteğe bağlı)** — "Gerekçeni yazarsan ileride hangi tezin tuttuğunu ölçebiliriz." Not dolu ise Karar Günlüğü'ne de otomatik kayıt önerilir.
- **Opsiyon sekmesi:** Hisse, CALL/PUT, Alış / Satış (yazdım), Kullanım fiyatı, Vade, Kontrat, Prim ($, kontrat başı hisse fiyatı cinsinden), Tarih, Neden.
- Satışta: mevcut adet gösterilir, "Tamamı" kısayolu, kaydetmeden önce FIFO'ya göre tahmini gerçekleşen K/Z önizlemesi.

### 9.3 Nakit İşlemi ve İşlemlerim
- **Nakit modalı:** "Defterdeki nakit: 20,00 $". Seçenekler: + Para yatırdım · − Para çektim · ≡ Nakit görünmüyor/yanlış → güncel bakiyeyi düzelt. Tutar, tarih, not. Açıklama: "Alış ve satışların nakde etkisi defterden kendiliğinden gelir; burada yalnız hesaba giren/çıkan parayı yaz."
- **Tüm işlemlerin (modal veya `/islemler`):** tarih azalan liste; satırda ticker, tür rozeti (AÇILIŞ gri, ALIM yeşil, SATIŞ kırmızı), `adet × fiyat`, satışta gerçekleşen K/Z rozeti, not (tırnak içinde, italik), **düzelt** / **sil**. Üstte "🗂 Ceplere dağıt" (toplu cep atama), altta "🧹 Her şeyi silip baştan başla" (iki aşamalı onay). Filtre: ticker, tür, cep, tarih aralığı. CSV dışa/içe aktarma.

### 9.4 Kapananlar (`/kapananlar`)
Tamamen sıfırlanmış `(pocket, ticker)` çiftleri ve kapanmış opsiyonlar.
- Üst kartlar: kapanan pozisyon sayısı (hisse/opsiyon), toplam gerçekleşen K/Z (kâr/zarar adedi), en iyi kapanış, en kötü kapanış.
- Tablo: Hisse · Cep · Adet · Ort. Alış · Ort. Satış · K/Z $ · K/Z % · **Tutuldu** (ilk alıştan son satışa gün; açılış lotu olan pozisyonda "—") · Kapanış tarihi (varsayılan sıralama).
- Not: "Kısmen satıp tutmaya devam ettiğin hisseler burada yer almaz; o satışlar hissenin defterinde durur."

### 9.5 Kişisel Portföy analizi (`/analiz`) + Portföyüne sor
Analiz **seçili kapsam** için çalışır (Ben / Eşim / Aile); arşiv kapsam başına ayrıdır, kota hane başınadır. Aile analizinde ek bölüm: "Ailece yoğunlaşma" (iki kişide ortak hisseler ve birleşik ağırlıkları) ve varlık dağılımı özeti. "Bugünkü analizi çalıştır" → sunucu payload'ı hesaplar → Claude anlatıyı yazar → HTML rapor olarak saklanır (tarih seçici + "HTML indir"). Bölümler:

1. **Karar bandı:** piyasa havası etiketi (§4.13), pozisyon sayısı, tek cümlelik karar başlığı, sağlık skoru dairesi, "Geçen analize göre" değişim satırı (beta, en büyük sektör; ok yön, renk iyi/kötü).
2. **Dünden bugüne:** önceki analizden beri çıkan/eklenen pozisyonlar, gerçekleşen satışlar (defterden), bilanço penceresine girenler, skor değişimi.
3. **Cebinden ne çıkar:** toplam değer, bugün $/%, tipik gün stresi, sert gün senaryosu, nakit tamponu; Portföy vs SPY vs QQQ bugün; **bugünkü hareketin sahibi** (en çok katkı veren 3 hisse + "diğer N"); gerçekleşen K/Z (bu ay, tamamı, ayın en kötüsü); TL bazında değişim.
4. **Neden bu skor:** her bant için değer, bant ve kesinti (§4.8); effN cümlesi.
5. **Pozisyonların:** sonuç cümlesi (kaçı sağlıklı/kırılgan/bitti) + tablo: Hisse (lot, etiket) · Ağırlık · Bugün · K/Z $ · K/Z % · Trend · 50G/200G okları · 52h zirveden · Bilanço (gün) · Planın (stop/hedef). Açılır pozisyon kartları: maliyet, değer, pivot rayı (S2–R2), trend, kullanıcının notu/tezi, çıkış planı, "rejim uyumu" (trend sağlıklı ama ağırlık çok yüksek vb. kural tabanlı cümle).
6. **Önümüzdeki 7 gün:** yalnız portföydeki bilançolar, gün gün, tepki istatistiğiyle (§4.12).
7. **Riskler:** veriden tetiklenen aktif uyarılar (çifte yoğunlaşma: hisse + sektör/tema aynı risk; bilanço penceresi; yapısal zayıf pozisyon: trend < 40; yüksek beta + gergin piyasa; kural ihlalleri) + sabit eğitim kartları (toparlanma asimetrisi: %20 kayıp +%25, %50 kayıp +%100 ister).
8. **Koruma çerçevesi:** VXN/VIX yüzdelik sırası, en kırılgan yön; Koruma sayfasına bağlantı. İşlem önerisi yok.
9. **Takip planı:** 3–5 koşullu soru ("MU bilançoda ±%8,1 bandını aşarsa? → …"). Model üretir ama yalnız payload'daki sayılarla.
10. **Perde arkası:** ham payload JSON (açılır).
11. **Şeffaflık:** üretilen analiz sayısı, kullanılan veri kaynakları, doğrulanamayan girdiler.

**Portföyüne sor:** son analizin payload'ı bağlam olarak verilir; günde 5 soru; örnek sorular çip olarak ("En riskli pozisyonum hangisi?", "NVDA'yı %25'e indirirsem beta ne olur?"). Hesap gerektiren sorularda model `simulate` aracını çağırabilir (Claude tool use: `simulate`, `get_position`, `get_rules`).

### 9.6 Karar Simülatörü (çekmece + `/simulator` tam ekran) ✅
Girdi: **Sat / Al**, hisse (portföyden seçim ya da serbest sembol), **adet** ya da **tutar $** ya da **Tamamı**. Hesapla → hiçbir şey kaydedilmez.

Çıktı:
- Başlık: "AMZN'dan 59,08 lot (15.452 $) satarsan".
- Rozetler: Nakit %0,0 → %8,4 · Zarar/Kâr (FIFO ile tahmini gerçekleşen) · Piyasa hassasiyeti 1,74 → 1,85.
- **Sonuç satırı** (🔴/🟡/🟢): [VARSAYIM] 🔴 bir sağlık bandı kötüye geçiyorsa veya beta ≥ 0,10 artıyorsa ("Portföyün karakteri ölçülebilir biçimde değişir"); 🟢 en az bir bant iyileşiyor ve hiçbiri kötüleşmiyorsa; aksi 🟡.
- **ÖNCE → SONRA** tablosu: En büyük 3 · Etkin hisse (effN) · Nakit $.
- **RİSK** tablosu: Piyasa hassasiyeti (beta, 120 gün, hisse tarafı) · Oynaklık (60 gün, yıllık) · Bilanço penceresi (14 gün).
- Alt not: "Ortalama maliyetle gerçekleşen: −359 $ (−%2,3) · gerçek satışta FIFO uygulanır."
- Düğmeler: Tam simülatörü aç · İşlem Ekle ile sat (formu önceden doldurur) · Karar Günlüğü'ne yaz.
- Tam ekran: birden fazla bacaklı senaryo (ör. NVDA'nın yarısını sat + AMD al), tema ve sektör önce/sonra çubukları.

### 9.7 Kurallarım ✅
Kurallar **kapsam başına**: Ben, Eşim ve Aile için ayrı setler. Aile setine ek olarak **varlık sınıfı kuralları**: "Hisse en çok %", "Altın en az %", "Mevduat + fon (TL likidite) en az %". Kaydırıcılar (her biri "Kural yok" durumuyla başlar; açılınca değer görünür). Her kaydırıcının altında son analizdeki gerçek değer: "Raporda: NVDA %40,4".
- **Portföy dağılımı:** Tek hissede en çok (%), Tek sektörde en çok (%), Nakitte en az (%)
- **Piyasa hassasiyeti:** Beta en çok
- **Her pozisyon için (maliyetten bugüne):** Zarar sınırım (%), Kâr sınırım (%)
- Not: "Dağılım oranları nakit dahil toplam üzerinden; beta yalnız hisse tarafı; zarar/kâr yalnız hisselerde. Çıkış Planı olan hisseye bu iki sınır uygulanmaz."
- Kaydet / Vazgeç. İhlaller: ana sayfada rozet, analizde risk maddesi, bildirim (günde bir kez, aynı ihlal tekrarlanmaz).

### 9.8 Karar Günlüğü ✅
- Günlük **kişi başınadır** (girişte sahip seçilir, kapsamdan ön-doldurulur); aile kapsamında iki günlük birleşik listelenir, isabet karnesi kişi başına ayrı gösterilir.
- Girdi: Hisse · Aldım / Sattım / İzliyorum · Neden. Kaydedildiği andaki fiyat otomatik yazılır (geçmiş tarihli girişte o günün kapanışı).
- Liste: ticker, tür, fiyat, gerekçe (tırnak içinde), tarih, ×.
- **İsabet karnesi:** karar fiyatı ile **30 takvim günü sonraki kapanış** karşılaştırılır. "Aldım" → yükseliş isabet, "Sattım" → düşüş isabet; **±%2 içi "yönsüz"**; "İzliyorum" karneye girmez. Gösterim: Tuttu / Tutmadı / Yönsüz sayıları, ortalama mutlak hareket, bekleyen ölçüm sayısı. **Oran yalnız n ≥ 20 olunca** gösterilir ("erken sayı yanıltır").
- Ölçüm her gün 16:15 NY işinde yapılır.

### 9.9 Koruma (`/koruma`) ✅ (opsiyon zinciri gerekir)
Amaç: "Borsa düşerse portföyün ne kadar etkilenir, nasıl azaltırsın?" sorusunu araba sigortası benzetmesiyle, üç soruda cevaplamak. **İşlem önerisi değil, örnek hesap.**

**Üst özet:** toplam değer, hisse sayısı, "Nasdaq %1 düşünce portföyün %1,8 düşüyor (son 6 ayda ölçüldü, uyum %86)" (beta_6m vs QQQ ve R²), çip hisseleri payı, ağırlık listesi, sigorta fiyat sırası (VXN 1 yıllık yüzdelik, 0 = en ucuz gün).

Tanımlar: `E` = hisse tarafı değeri, `β` = beta_6m, `Q` = QQQ son fiyatı, `m` = Nasdaq (QQQ) değişimi, `N_full = E×β / (100×Q)`.

1. **Kaybının ne kadarı karşılansın?** Çeyreği (0,25) · Yarısı (0,5) · Tamamı (1,0) → `n = max(1, round(N_full × kapsama))`; gösterilen **karşılanan oran** = `n×100×Q / (E×β)` (ör. 1 poliçe %21, 5 poliçe %104 ✅). Her şık için "Nasdaq %10 düşerse kaybın X yerine Y".
2. **Koruma hangi düşüşten sonra başlasın?** Hemen (%1) · %2,5 · %5 · %10 → kullanım fiyatı `K` = listelenen strike'lar içinde `Q×(1−eşik)`'e en yakın ✅ (668,09 × 0,975 → 651). Her şık için bedel ve "Nasdaq %X düşünce portföyün ≈ %β·X düşer".
3. **Bedelini nasıl ödeyeceksin?**
   - **Peşin:** n adet put al; bedel = n × 100 × ask (yoksa mid).
   - **Yükselişin bir kısmından vazgeç (collar):** ek olarak n adet OTM call yaz; call strike = ince ayardaki "vazgeçme sınırı" (varsayılan Q×1,05); bedel = put − call primi. Uyarı: opsiyon satış izni gerekir.
   - **Ters fon:** PSQ (−1x) ya da SQQQ (−3x) ile `E×β×kapsama` nominal; peşin bedel yok; aylık maliyet aralığı = nominal × (gider oranı/12) ile nominal × (gider oranı/12 + kaldıraç² × σ²_aylık / 2) arası [VARSAYIM, yaklaşık; σ = QQQ 60 gün oynaklığı].
   - **Sadece hisse sat:** `E × kapsama` kadar satış (ör. yarısı → 91.949 $ ✅).

**Sonuç paneli:** özet cümle; "Nasdaq %5 düşerse kaybın −12.828 $ (korumasız −16.091 $)"; bedel (bir kerelik, gün sayısı, portföye oranı); **başabaş** = `1 − (K − prim_hisse_başı)/Q` → "Nasdaq en az %3,6 düşerse kendini öder" ✅; "Nasdaq %5 yükselirse kazancın". 
**Örnek emir:** "2 adet QQQ 18 Aralık 651 PUT (alış) — 7,17 $ × 100 = 1.434 $" + terim açıklaması (QQQ, PUT, strike, vade, 1 poliçe = 100 QQQ = 66.809 $).
**Senaryo eğrisi:** x = Nasdaq değişimi (−%25…+%15), y = $ K/Z; gri kesikli korumasız (`E×β×m`), yeşil korumalı, yeşil alan sigortanın ödediği bölge. Kaydırıcı "Dene — Nasdaq şu kadar değişirse".
**Ödeme fonksiyonu (vade sonu, içsel değer):** `Q_T = Q(1+m)`; put getirisi `n×100×max(K−Q_T,0)`; "koruma şu düşüşte bitsin" seçilirse put spread: `− n×100×max(K₂−Q_T,0)`, `K₂ = Q×(1−bitiş)`; collar'da `− n×100×max(Q_T−K_c,0)`. Tablo satırları: −%20, −%10, −%5, −%2,5, −%1, 0, +%1, +%2,5, +%5, +%10 → Korumasız · Bu seçimle · Bedel dahil.
**İnce ayar:** süre (≈2 hafta / ≈11 hafta: zincirdeki ilk ≥14 gün ve ilk ≥75 gün vadesi), korumanın bittiği yer (bitmesin, %10, %15, %20), vazgeçme sınırı, ters fon türü, **çip hisseleri için SMH poliçesi** (yarı iletken payı, 1 SMH poliçesinin bu payın kaç katı olduğu).
Doğrulama örneği kaynakta: E = 183.898 $, β = 1,75, Q = 668,09 → N_full = 4,82 → tam koruma 5 poliçe; %5 düşüşte korumasız kayıp 16.091 $; 2 × 651 put @7,17 → korumalı kayıp 12.828 $, bedel dahil 14.262 $ ✅.

### 9.10 Porttech — hisselerinin teknik durumu (`/porttech`)
Her işlem günü sabah otomatik üretilir (önceki kapanış verisiyle), tarih seçiciyle arşiv. "📈 Raporumu üret" ile elle yeniden üretim.
- **Tek cümle özet:** "14 hissenin 0'ı sağlıklı, 1'i kırılgan, 13'ünde trend bitmiş (…). En yakın bilanço MU, 23 Ara."
- **Tablo:** Hisse · Ağırlık · Fiyat · Gün % · Trend puanı + etiket · Weinstein evresi (+ 4 hafta rozeti) · Çıkış fiyatı (uzaklık) · Bilanço · Sektör ETF'i (XLK, XLY, XLC, XLV, XLI, ITA, IGV, SMH… `config/sector-etf.ts`) · renk şeridi.
- **Hisse hisse kartlar:** 🔴/🟡/🔵 ikon, ağırlık, ad, "trend puanı · etiket · çıkış (son swing dibi (tarih))", Claude'un tek cümlesi + 2–3 cümlelik detay (SMA20/50/200 değerleri, RSI değişimi, hacim durumu, direnç/destek, bilanço kaç gün sonra). Sayılar payload'dan.
- **Açıklama kutusu:** trend bantları, çıkış fiyatının anlamı, Weinstein evreleri.

### 9.11 Haberlerim / PortNews (`/haberler`)
- Son 24 saat, yalnız portföydeki hisseler. Kaynak: Yahoo haber akışı (başlık, yayıncı, link, tarih). **Makale gövdesi kopyalanmaz**; Claude yalnız başlık ve varsa kısa özet üzerinden Türkçe başlık + kendi cümlesiyle "neden önemli" yazar.
- Üst özet: "Bugün bullish haberler çoğunlukta · 13 hissende materyal haber; 7 olumlu, 1 olumsuz, 5 karışık" + sayaç kutuları (BULLISH, KARIŞIK, BEARISH, TOPLAM).
- **Bugün öne çıkan 3 gelişme** (yüksek etki + ağırlık): ticker, ad, etki rozeti, Türkçe başlık ↗ (kaynağa link), 💡 Neden önemli, yayıncı · tarih, hissenin günlük %'si.
- Hisse çipleri (günlük %, haber sayısı, cep) → tıklayınca hisse bölümü: ton rozeti, numaralı haberler (başlık, yayıncı/tarih, 1 cümle özet, #etiketler), **"Yani:"** tek cümle sentez.
- Kısa sözlük (raporda geçen terimler, açılır). Kaynak notu: "Özet haberin yerini tutmaz."

### 9.12 İşlem Öncesi Kontrol (`/kontrol`) ✅
Girdi: Hisse, Tutar ($); isteğe bağlı Çıkış seviyesi ($), Hedef fiyat ($). "Hiçbir şey kaydedilmez. Eğitim aracıdır, alım sinyali değildir."
Başlık: "AMD · Son kapanış 463,70 $ (1 Ara) · ≈ 10,8 adet" + "Kısaca:" cümlesi + "1 kırmızı · 3 sarı · 2 yeşil".

**Işıklar:**
| Işık | Kural |
|---|---|
| Boyut | tutar / toplam portföy: ≤ %5 🟢, %5–10 🟡, > %10 🔴 ✅ |
| Yoğunlaşma | alım sonrası **tema** payı (ve hisse payı): > %20 🟡, > %30 🔴 ✅; aynı temadaki diğer pozisyonlar listelenir |
| Takvim | önümüzdeki 14 günde bilanço yok 🟢; 4–14 gün 🟡; ≤ 3 gün 🔴 [VARSAYIM: sarı/kırmızı ayrımı] |
| Trend | fiyatın SMA200 ve SMA50'ye uzaklığı: ikisinin de üstünde 🟢, karışık 🟡, ikisinin de altında 🔴 |
| Çıkış | yazılı değilse 🟡 ("yanıldım diyeceğin seviyeyi yazarsan kaç dolar kaybedeceğini gösteririm"); yazılıysa olası kayıp $ ve portföye oranı: ≤ %1 🟢, %1–2 🟡, > %2 🔴 [VARSAYIM] |
| Risk/ödül | (hedef − fiyat)/(fiyat − çıkış): ≥ 2 🟢, 1–2 🟡, < 1 🔴; eksikse 🟡 |

**Bağlam (ışık değil, bilgi):** Teknik (trend puanı, etiket) · Sektör (sektör ETF'inin 1 hafta / 1 ay getirisi) · Haberler (son haberlerin tonu, Claude sınıflandırması) · Piyasa havası (VIX, §4.13). Her biri "işlemin lehine / aleyhine / karışık".
Sonda: "Gerçek alımı yaptıysan İşlem Ekle'den gir" düğmesi (formu doldurur).

### 9.13 Bildirimler
Uygulama içi bildirim listesi + (isteğe bağlı) **Telegram bot** (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`) veya Web Push. Türler: kural ihlali, stop kırılımı, sert hareket, bilanço yaklaşıyor (7 gün / 1 gün), sabah raporu hazır, karar ölçüldü. Ayarlar sayfasında tür bazında aç/kapa.

### 9.14 Hisse sayfası (`/hisse/[ticker]`) — destekleyici
TradingView grafiği, trend kartı (§4.9–4.11), bilanço tepki istatistiği, haberler, defterdeki işlemler, çıkış planı (stop/hedef girişi), takip listesine ekle. Portföy dışı hisseler için de çalışır (İşlem Öncesi Kontrol ve Simülatör buraya bağlanır).

---

### 9.15 Hesaplar ve sahipler (`/hesaplar`)
- Sahipler: ad, kısa ad, renk (ilk kurulumda iki sahip: Mustafa, Eşim).
- Hesaplar: ad, tür, kurum, para birimi, sahip(ler) ve paylar (ortak hesapta varsayılan %50/%50; toplam %100 doğrulanır), açılış tarihi, arşivle.
- "Hesap ekle" sihirbazı: tür seç → sahibi seç → açılış bakiyesi/pozisyonlar (hisse için CSV veya ekran görüntüsünden ekleme, §10).
- **Tüm formlarda hesap seçimi zorunlu** ve kapsamdan ön-doldurulur: kapsam "Eşim" ise İşlem Ekle formu eşin hesabıyla açılır; "Aile" ise kullanıcı hesabı seçer. Formun üstünde sahip rengiyle "Kimin adına: Eşim · Ziraat" etiketi görünür (yanlış kişiye işlem girmeyi önler).
- **Aile içi transfer** formu: kaynak hesap → hedef hesap, tutar, kur (farklı para birimindeyse), tarih.

### 9.16 Altın (`/altin`)
- Kapsamdaki altın hesapları; gram ve ons ayrı satır. Alış/satış (FIFO), ortalama maliyet (TL ve USD), güncel gram fiyatı ve ons fiyatı, gerçekleşmemiş K/Z (TL ve USD).
- Grafik: gram altın TL fiyatı + ons USD fiyatı, maliyet çizgisi.
- Makas düzeltmesi ayarı (§4.15).

### 9.17 Mevduat (`/mevduat`)
- Aktif mevduatlar tablosu: hesap, sahip, anapara, brüt oran, stopaj, başlangıç, vade, kalan gün, bugüne kadar net faiz, vade sonu net tutar.
- "Mevduat ekle", "Vade doldu / yenile" (yeni oran girişi), "Bozdur".
- Alt bilgi: aylık ortalama net getiri, en yakın vade. Vade takvimi şeridi.

### 9.18 Fonlar (`/fonlar`)
- TEFAS fon pozisyonları: kod, ad, tür (para piyasası, borçlanma araçları, hisse…), pay, maliyet, son fiyat (tarihiyle), değer, K/Z, getiri.
- Fiyat güncelle: "TEFAS'tan çek" (çekici açıksa) veya satır içi elle fiyat girişi. 3 iş gününden eski fiyatlarda sarı rozet.

### 9.19 Vergi dökümü (`/vergi`)
- Sahip ve yıl seçimi; o kişinin hesaplarındaki tüm gerçekleşen satışlar (hisse, altın, fon) ve mevduat net faizleri.
- Satış satırları: tarih, varlık, adet, alış tarihi/fiyatı (FIFO eşleşmesi), satış fiyatı, kazanç (işlem para biriminde ve satış günü kuruyla TL'de).
- CSV indir. Not: "Bu döküm mali müşavirine yardımcı olmak içindir; vergi hesabı yapmaz. Yurt dışı hisse kazançlarının beyanında endeksleme ve kur kuralları için mali müşavirine danış."

## 10. Görüntüden işlem ekleme akışı
1. Kullanıcı aracı kurum ekran görüntüsü yükler (pozisyon listesi ya da işlem geçmişi).
2. Sunucu görüntüyü Claude'a verir; çıktı şeması §7. Sembol Yahoo'da doğrulanır.
3. **Önizleme tablosu**: her satır düzenlenebilir; mevcut defterle çakışma uyarısı (aynı gün aynı adet/fiyat). Pozisyon ekranından geldiyse varsayılan tür `OPEN`.
4. Onay → `commit`. Hiçbir şey onaysız kaydedilmez.

---

## 11. Güvenlik ve gizlilik
- Tüm gizli anahtarlar `.env.local`: `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL`, `FMP_API_KEY` (opsiyonel), `TELEGRAM_*`, `APP_PASSCODE`, `SESSION_SECRET`. Repo'ya girmez; `.env.example` sağlanır.
- Uygulama yalnız Tailscale arayüzüne bind edilir ya da önünde kimlik doğrulama vardır.
- Günlük SQLite yedeği (`data/backups/portfolio-YYYY-MM-DD.db`, 30 gün sakla).
- Uygulama hiçbir aracı kuruma bağlanmaz ve emir göndermez.

---

## 12. Kabul testleri (Vitest) — kaynak siteden doğrulanmış değerler

Seed işlemleriyle (`seed/transactions.csv`) aşağıdakiler **birebir** çıkmalı (±0,01 $):

| Test | Beklenen |
|---|---|
| TSLA 4 Kas satış 10 @389,45 (FIFO, açılış 348,75) | +407,00 $ |
| TSLA 4 Kas satış 23,484117333 @389,79 | +963,79 $ |
| CEG 23 Eki satış 10,054770486 @253,60 | −232,77 $ |
| EOSE 5 Eki satış 227,914486279 @3,09 | −38,75 $ |
| EOSE 23 Eki satış 1000 @1,70 | −1.560,00 $ |
| ORCL 25 Eyl satış 20 @138,16 | −492,60 $ |
| AMD 1 Eyl satış 65,497897214 @458,94 | −434,91 $ |
| AMD 2 Eyl satış 71,858604706 @460,00 | −400,97 $ |
| Toplam gerçekleşen K/Z | −1.789,21 $ (kaynak −1.789,20 gösteriyor; ±0,02 tolerans) |
| Kapananlar | 5 hisse: TSLA +1.370,79 (+%11,74), CEG −232,77, EOSE −1.598,75 (−%39,94), ORCL −492,60, AMD −835,88 |
| Açık pozisyon sayısı | 14 (NVDA, SMH, MU, AMZN, SPCX, BE, TEM, META, RKLB, GOOGL, PLTR, CLS, NASA, NBIS) |
| Sağlık skoru (NVDA %40,4, Tech %53,7, β 1,55) | 40 |
| Dönem yüzdesi (V₀=220.786, açılış=9.696, kâr=−47.975) | −%20,82 |
| Hedge (E=183.898, β=1,75, Q=668,09) | N_full=4,82; tam=5; 1 poliçe kapsama %21; 2×651P @7,17, m=−%5 → −12.828 $; başabaş %3,6 |
| Tipik gün stresi (V=234.261, VIX=16,1, β=1,55) | ≈ ±3.680 $ |
| Karar günlüğü (Aldım @100, 30 gün sonra 101,5) | FLAT (±%2 içi) |

**Çoklu sahip ve çoklu varlık (sentetik testler):**

| Test | Beklenen |
|---|---|
| Mevduat: 100.000 TL, brüt %40, 32 gün, stopaj parametresi 0,15 (test girdisi) | brüt faiz 3.506,85 TL · net 2.980,82 TL |
| Gram altın: ons 4.000 $, USDTRY 42 | 5.401,32 TL/gram |
| Ortak hesap %50/%50, değer 1.000 | Ben 500 · Eşim 500 · Aile 1.000 |
| Ben: NVDA 60k / toplam 100k; Eşim: NVDA 20k / toplam 50k | Aile NVDA payı %53,3 (kişi bazında %60 ve %40) |
| Ben'in TL hesabından Eşim'in aracı kurumuna 10.000 TL transfer | Aile kapsamında dış akış 0; Ben −10.000, Eşim +10.000 dış akış |
| Aynı hissede iki sahibin satışı | FIFO lotları birbirine dokunmaz; gerçekleşen K/Z kişi başına ayrı |
| USD gösterimde TL mevduat | her günün kendi USDTRY kuruyla çevrilir; kur değişimi getiriye yansır |

Ayrıca: FIFO kısmi lot, fazla satış reddi, OPEN'ın nakde dokunmaması, geri tarihli işlemde snapshot yeniden hesaplama, NY yaz/kış saati geçişinde snapshot zamanı, ortak hesap paylarının toplamının %100 olmaması durumunda kaydın reddedilmesi.

---

## 13. Yol haritası (her faz kendi içinde çalışır durumda teslim edilir)

1. **Çekirdek:** iskelet, kimlik, **tam şema (sahipler, hesaplar, paylar, para birimi alanları dahil, ilk günden)**, kapsam seçici (Ben/Eşim/Aile) ve ₺/$ anahtarı, kur serisi, seed import, FIFO + nakit, Yahoo sağlayıcı, Hisse Portföyü sayfası (performans ızgarası, cep tablosu, dağılım), işlem/nakit formları, İşlemlerim, Kapananlar, snapshot işi, performans grafiği. *Kabul: §12'deki defter testleri geçer; ana sayfa canlı fiyatla açılır.*
2. **Teknik motor:** trend puanı, Weinstein, çıkış fiyatı, pivotlar, bilanço istatistiği; Porttech sayfası (önce anlatısız), tablo sütunlarına Trend/Weinstein.
3. **Karar araçları:** Kurallarım, Simülatör, Karar Günlüğü, İşlem Öncesi Kontrol.
4. **Claude katmanı:** Porttech anlatıları, PortNews, Kişisel analiz raporu, Portföyüne sor, görüntüden ekleme.
5. **Koruma:** opsiyon zinciri, hedge hesapları, senaryo eğrisi ve tablo, ince ayarlar.
6. **Cila:** PWA, bildirimler (Telegram), mobil alt sekme, opsiyon pozisyonları (P5), FMP sağlayıcısı, yedekleme.
7. **Çoklu varlık ve aile:** Genel Bakış (§9.0), Hesaplar sihirbazı ve aile içi transfer (§9.15), Altın (§9.16), Mevduat (§9.17), Fonlar + TEFAS çekici (§9.18), varlık sınıfı kuralları, aile analizi bölümü, Vergi dökümü (§9.19). *Kabul: §12 çoklu sahip testleri geçer; eşin bir mevduatı ve bir altın hesabı girildiğinde Aile görünümünde toplam ve dağılım doğru çıkar.*

> Faz 1'de şema çoklu sahip ve çoklu varlığa hazır kurulur, Faz 7 yalnız ekran ve değerleme ekler. Şemayı sonradan değiştirmek gerekmemeli.

Her fazın sonunda: `pnpm test`, `pnpm build`, ekran görüntüsüyle kısa kontrol.

---

## Ek A — Kaynak platformda görülen URL yapısı (yalnız referans)
`/alanim` (ana) · `/alanim/porttech` · `/alanim/koruma` · `/alanim/haberler` · `/alanim/islem-kontrol` · `/alanim/kapananlar` · `/alanim/analiz` · `/alanim/simulator` · `/alanim/bildirimler` · `/mercek` (analiz girişi) · `/hisse/[ticker]`. API örnekleri: `/api/alanim/inbox`, `/api/alanim/analiz-frame?id=`. Teknoloji: Next.js (Turbopack), Tailwind, Geist, PWA (manifest + service worker), Railway. Veri: FMP (fiyat), Unusual Whales (opsiyon, yedek fiyat).

## Ek B — Bilinen belirsizlikler
- Kaynak "TrendCheck" ve "Röntgen yapı skoru" formülleri görünmüyor → §4.9 bizim tanımımız; sayılar kaynakla birebir tutmayacak.
- Sağlık skorunun sarı bant kesintileri görünmüyor → §4.8 [VARSAYIM].
- Kaynak, analiz raporunda Nasdaq'a göre 120 gün, koruma sayfasında QQQ'ya göre 6 ay beta kullanıyor; iki değer farklı çıkar (1,55 vs 1,75). Bu bilinçli; her ekranda hangi pencerenin kullanıldığı yazılmalı.
- Seed'deki işlemler 2026 yılına aittir; kaynakta yıl yazmıyordu, sıralamadan çıkarıldı.
