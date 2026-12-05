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
| Fiziki altın | Gram dışında çeyrek / yarım / tam / ikibuçukluk / beşli / Ata-Reşat / Ata beşli / 22-18-14 ayar gram (has altın içeriğiyle) | Ailede her türden altın var; gram/ons modeli ziynet altını karşılamıyor |
| Altın fiyatı | GC=F + makas ayarı + elle fiyat (`gold_price_overrides`) | Banka/kuyumcu fiyatı farklı |
| Fiyat geçmişi | Değerlemede düzeltilmemiş `close`; bölünmeler `corporate_actions` ile | `adj_close` × düzeltilmemiş adet çift düzeltme yapar |
| Vergi | Yalnız döküm/dışa aktarma; vergi hesaplanmaz | §9.19; OPEN lotlarının gerçek alış bilgisi yok (`orig_acq_date`, `orig_cost` alanları hazır) |
| Açılış değeri (9.696 $) | Varsayılan: OPEN o günün (hafta sonuysa sonraki işlem gününün) kapanışıyla değerlenir; `app_settings.opening_mode = entry` ile giriş fiyatına çevrilebilir. `pnpm prices:check-opening` ikisini 9.696 $ ile karşılaştırır | **Doğrulandı (4 Ara 2026, gerçek Yahoo verisi):** kapanışla 9.694,54 $ (fark −1,46 $, yuvarlama), girişle 9.873,82 $. Varsayılan doğru |
| Eksik fiyat | Bir sembolün hiç fiyatı yoksa o günden itibaren değer kaydı yazılmaz (sıfır değer kaydedilmez); fiyatı eski olan gün işaretlenir | Yanlış performans yerine boşluk |
| Değer kaydı zamanı | 16:15 New York (yaz: 23:15, kış: 00:15 TSİ); son kayıt günü her eşitlemede yeniden yazılır | Kapanış sonrası düzeltmeler yakalanır |
| Hisse ekranı para birimi | Pozisyonlar USD; toplamlar ve dönem kartları seçili birimde (TL ise her gün kendi kuruyla) | §4.14 |
| Yedek | `VACUUM INTO`, bütünlük denetimi, 30 gün | WAL açıkken dosya kopyası güvenli değil |
| Genel Bakış başlığı | Toplam ve dönem kartları TL; dokununca USD (üst çubuktaki ₺/$ varsayılanı değiştirir) | Mustafa, 4 Ara 2026 |
| Sonradan eklenen hesap | Hesabın ilk değer kaydında o gün var olan her şey "açılış eklenen" sayılır (dış akış hariç) | Eşin hesapları aileye eklenince kâr gibi görünmesin |
| "Zaten vardı" mevduat | Girdiği gündeki değeriyle (işlemiş faiz dahil) açılış eklenen | Anaparayla eklense geçmiş faiz kâr sayılırdı |
| Mevduat yenileme (oran değişimi) | Otomatik yenilenen mevduatın geçmiş dönemleri ayrı satırlara dökülür; son vadeden yeni oranla yeni dönem | Oran değişince geçmiş değer yeniden yazılmasın |
| Stopaj varsayılanı | `config/tax.ts`: TL 6 aya kadar %17,5, 1 yıla kadar %15, üstü %10; USD %25 [VARSAYIM]; her mevduatta düzenlenir | Oranlar dönemsel değişiyor; dekont esas |
| Fon fiyatı | Elle giriş; alış/satış fiyatı o günün fiyatı olarak da kaydedilir; 3 iş gününden eski fiyat uyarılır. TEFAS çekici sonraya | TEFAS'ın resmi API'si yok |
| Sayı girişi | Virgül varsa tr-TR (1.234,56); yoksa yalnız 3'lü gruplu nokta binliktir (250.000), diğer nokta ondalık (1.912345) | Fon fiyatı yazarken karışıklık |
| Kişiler | İsim, kısa ad ve renk Hesaplar sayfasından değişir; çocuklar yeni kişi olarak eklenir. Hesap birden çok kişiye eşit payla ait olabilir | Mustafa, 4 Ara 2026: "Eşim" yerine isim, çocukların da adı |
| Kişiye göre hisse | Kişi ekranından hisse eklerken kişi sabittir; kişinin hisse hesabı yoksa ilk hissede "<İsim> · ABD Hisse" açılır, tek hesap varsa sorulmaz. Hisse ekranının dönem kartları yalnız hisse hesaplarından | Mustafa, 4 Ara 2026 |
| Sıfırlama | `pnpm db:reset -- --evet` hesapları ve tüm kayıtları siler, kişiler ve fiyat geçmişi kalır; önce data/backups/ altına yedek alır. Her Midas hesabı kendi sahibinin adına girilir; eşin Midas hesabı ayrıdır (aile toplamı "Aile" kapsamında görünür) | Mustafa, 4 Ara 2026 |
| Midas ekstresinden içe aktarma | `pnpm import:midas "<klasör>"` (hesap ekstre sahibinin, varsayılan ilk kişi; eşin ayrı Midas hesabı `--kisiler es` ile ayrı içe aktarılır) aylık PDF ekstreleri okur: gerçekleşen emirler (tarih New York günü, fiyat = işlem tutarı / adet, ücret ayrı), para yatırma ve döviz alış = yatırma, para çekme, nema = faiz, temettü brüt + stopaj. Her ay sonu adetler ekstreyle karşılaştırılır; nakit farkı 0,50 $ üstündeyse ve son ayda ADJUST ile eşitlenir. Bölünmeden önceki işlemler Yahoo bölünme bilgisiyle düzeltilir. Tekrar çalıştırmak güvenli. Ekstre PDF'leri depoya girmez | Mustafa, 4 Ara 2026 |
| Tasarım: örnek platform paleti | Ocean Depths yerine: zemin #0d1218, kart #1f2733 / #161c25, kenar #2a3343, yazı #e8edf5, soluk #8a95ad, mor vurgu #a586ff (üstünde koyu #12091f yazı), mavi #5aa2ff, kehribar zirve #f5b14c, kâr #27c281, zarar #ff5d6c; yazı tipi Geist (geist paketi) | Mustafa, 5 Ara 2026 |
| Hisse sayfası düzeni | Mustafa'nın kullandığı portföy platformundaki düzen örnek alındı: özet + dönem kartları, Cep/Tema dağılımı, performans grafiği (1H, AB, 1A, 3A, YB, 1Y, Tümü, tarih aralığı; zirve ve baz çizgisi; dönem K/Z para girişleri ayıklanarak), açılır son işlemler, sıralanabilir pozisyon tablosu. Genel Bakış da aynı grafiği kullanır | Mustafa, 5 Ara 2026 |
| Risk sayfası (Adım 4a) | `/risk`: sağlık skoru (§4.8 bantları), etkin hisse sayısı, ilk 3 payı, yıllık oynaklık (60 gün), NDX betası ve uyum R² (120 gün, bugünkü ağırlıklarla sabit), tipik gün = hisse değeri × VIX/√252 × β (nakitin betası 0 sayıldığı için toplam değil hisse değeri), sert gün = hisse değeri × %2 × β, 52 hafta zirvesinden uzaklık. Getirilerde temettü düzeltmeli kapanış kullanılır. Sektörler günlük eşitlemede Yahoo aramasından doldurulur; `sector_overrides` önceliklidir; ETF'ler sektör bandına girmez. ^VIX kıyas sembollerine eklendi | Claude, 5 Ara 2026 |
| Yedekler sayfası ve kısayollar | `/yedekler`: şimdi yedekle, indir, geri yükle (onay kutusu). Komutlar: `pnpm yedekle`, `pnpm yedekler`, `pnpm geri-yukle <no> --evet`. Geri yüklemeden önce mevcut hâl `geri-yukleme-oncesi-…` olarak yedeklenir; SQLite yedekleme API'siyle uygulama açıkken de tutarlı. Elle yedekler 30 gün temizliğine girmez | Mustafa, 5 Ara 2026 |
| Kurallarım (§9.7) | `/kurallar`: Ben / Eşim / Aile için ayrı setler; her kural "Kural yok" ile başlar. Tek hisse, tek sektör (ETF hariç), nakit en az, beta en çok, pozisyon başına zarar/kâr sınırı (maliyetten bugüne); aile setinde ayrıca hisse en çok, altın en az, mevduat+fon en az. İhlaller Genel Bakış ve Risk sayfasında kutu olarak; sağlık skorunu değiştirmez. Bildirim (§9.13) ertelendi | Claude, 5 Ara 2026 |
| Karar Simülatörü (§9.6) | `/simulator` (Hisse tablosunda "Dene"): en çok 6 bacak, adet / tutar / tamamı; son bilinen fiyatla; hiçbir şey yazılmaz. Önce→sonra: en büyük pozisyon, ilk 3, effN, en büyük sektör, nakit, beta, oynaklık, sağlık skoru, kural ihlali. Sonuç: bir bant kötüleşir ya da beta ≥ 0,10 artarsa kırmızı, en az biri iyileşip hiçbiri kötüleşmezse yeşil, yoksa sarı. Kâr/zarar ortalama maliyetle tahmin. Bilanço penceresi ve Karar Günlüğü'ne yazma ertelendi | Claude, 5 Ara 2026 |
