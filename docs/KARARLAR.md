# Konsey kararları (şartnameye göre farklar)

Şartnamede belirsiz ya da sessiz kalan noktalarda verilen kararlar. Değişirse burası güncellenir.

| Konu | Karar | Neden |
|---|---|---|
| Sayı saklama | Para, adet, fiyat ve oranlar ondalık metin; hesap `decimal.js` ile | REAL kayan nokta hatası birikir |
| Aynı gün sırası | `transactions.seq`; seed CSV sırası korunur | Aynı gün BUY, SELL'den önce işlenirse nakit eksiye düşer (testli) |
| Gerçekleşen K/Z yuvarlama | Satış başına kuruşa yuvarlanır, sonra toplanır → −1.789,21 $ | §12 beklentisi; yuvarlamasız toplam −1.789,20 $ (kaynağın gösterdiği) |
| Seed nakit düzeltmesi | ADJUST, kuruş altı dahil tam fark (≈ −0,20 $); öncesi nakit +20,20 $ | Nakit tam 20,00 $ olsun |
| ADJUST | Dış akış sayılır, not alanı gerekçe için | Düzeltme kâr gibi görünmesin |
| Temettü, stopaj, ücret, faiz | Ayrı nakit tipleri; getiri sayılır, dış akış değil | Vergi dökümünde brüt ve stopaj ayrı görünsün |
| Açılış bakiyesi | `OPENING_BALANCE` nakit tipi ve `deposits.is_opening` | Kayıttan önce var olan birikim kâr ya da akış görünmesin |
| Sahiplik payları | Baz puan (10.000 = %100) + `effective_from`; toplam %100 değilse ret | Pay değişikliği geçmişi yeniden yazmasın |
| Transferler | Her bacak kendi hesabının kapsam ağırlığıyla dış akış; aile kapsamında birbirini götürür | §4.16'nın genel hali |
| Mevduat yenileme | Vade sonu net tutar yeni anapara | Şartname sessiz |
| Fiziki altın | Gram dışında çeyrek / yarım / tam / 22 ayar birimleri (has altın içeriğiyle) | Gram/ons modeli ziynet altını karşılamıyor |
| Altın fiyatı | GC=F + makas ayarı + elle fiyat (`gold_price_overrides`) | Banka/kuyumcu fiyatı farklı |
| Fiyat geçmişi | Değerlemede düzeltilmemiş `close`; bölünmeler `corporate_actions` ile | `adj_close` × düzeltilmemiş adet çift düzeltme yapar |
| Vergi | Yalnız döküm/dışa aktarma; vergi hesaplanmaz | §9.19; OPEN lotlarının gerçek alış bilgisi yok (`orig_acq_date`, `orig_cost` alanları hazır) |
| Açılış değeri (9.696 $) | Varsayılan: OPEN o günün (hafta sonuysa sonraki işlem gününün) kapanışıyla değerlenir; `app_settings.opening_mode = entry` ile giriş fiyatına çevrilebilir. `pnpm prices:check-opening` ikisini 9.696 $ ile karşılaştırır | Giriş fiyatlarıyla 9.873,82 $ çıkıyor |
| Eksik fiyat | Bir sembolün hiç fiyatı yoksa o günden itibaren değer kaydı yazılmaz (sıfır değer kaydedilmez); fiyatı eski olan gün işaretlenir | Yanlış performans yerine boşluk |
| Değer kaydı zamanı | 16:15 New York (yaz: 23:15, kış: 00:15 TSİ); son kayıt günü her eşitlemede yeniden yazılır | Kapanış sonrası düzeltmeler yakalanır |
| Hisse ekranı para birimi | Pozisyonlar USD; toplamlar ve dönem kartları seçili birimde (TL ise her gün kendi kuruyla) | §4.14 |
| Yedek | `VACUUM INTO`, bütünlük denetimi, 30 gün | WAL açıkken dosya kopyası güvenli değil |
