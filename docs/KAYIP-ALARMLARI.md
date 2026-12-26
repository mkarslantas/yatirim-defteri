# Nasdaq için kayıp alarmları: araştırma özeti

26 Aralık 2026

## Sonuç

- Hiçbir gösterge güvenilir bir "şimdi sat" işareti vermiyor. İyi olanlar riskin yükseldiğini gösteriyor ve büyük düşüşlerde kaybı azaltıyor. Karşılığında uzun yükselişlerde kazancın bir kısmı kaçıyor.
- Endekste en çok işe yarayan ikili: 200 günlük ortalama ve son 20 günün oynaklığı.
- Tek hissede en iyi desteklenen sınır, zirveden %20 düşüş. %5 gibi dar sınırlar getiriyi düşürüyor.
- Alarm tek başına yetmeyebilir. 72 kişilik bir deneyde hatırlatma, zarardaki hisseyi satmayı artırmadı; otomatik emir artırdı ([Fischbacher ve ark. 2017](https://www.twi-kreuzlingen.ch/wp-content/uploads/2017/12/twi-rps-089-fischbacher-hoffmann-schudy.pdf)). Bu yüzden her hisse için önceden yazılan plan, alarmın içinde gösteriliyor.

## Uygulamaya eklenenler

| Alarm | Açılır | Kapanır |
|---|---|---|
| Nasdaq ana yön | 200 günlük ortalamanın %3 altı | %3 üstü |
| Nasdaq oynaklık | 20 günlük, yıllık %25 | %20 altı |
| Nasdaq risk durumu | Biri açık: Dikkat. İkisi açık: Yüksek risk | İkisi de kapanınca |
| Nasdaq zirveden düşüş | %10 ve %20 | %5 ve %10 |
| Korku eğrisi (VIX / 3 aylık VIX), yalnız bilgi | 3 kapanış 1'in üstünde | 0,95 altı |
| Hisse zirveden düşüş (alındığından beri) | %20, %35, %50 | %10, %25, %40 |
| Yaklaşan bilanço | 5 gün kala | |

## Kendi denememiz

Nasdaq Bileşik, Ekim 1999 – Aralık 2018 günlük kapanış. Alarmın açıldığı günün kapanışında nakde geçildiği varsayılır, nakit faizi yok, işlem başına %0,05 masraf, temettü ve vergi yok.

| Kural | Yıllık getiri 1999–2018 | En büyük düşüş | Yıllık getiri 2009–2018 | En büyük düşüş |
|---|---|---|---|---|
| Al ve tut | %4,7 | −%77,9 | %14,5 | −%23,6 |
| Yalnız ana yön | %5,3 | −%59,2 | %9,8 | −%23,5 |
| Yalnız oynaklık | %8,8 | −%26,5 | %13,1 | −%15,6 |
| İkisi birden (Yüksek risk) | %7,9 | −%57,9 | %14,0 | −%18,7 |
| Herhangi biri (Dikkat) | %6,2 | −%23,5 | %8,9 | −%23,5 |

| Durum | Gün sayısı | Yıllık oynaklık | Sonraki 3 ayda görülen en kötü düşüşün ortancası |
|---|---|---|---|
| Sakin | 2.845 | %15 | −%3,2 |
| Dikkat | 814 | %26 | −%4,6 |
| Yüksek risk | 1.173 | %40 | −%11,2 |

Sınırlar: oynaklık eşiği (%25/%20) aynı veride denenen birkaç değer arasından seçildi, bu yüzden sonucu olduğundan iyi görünebilir. Dönem 2000 çöküşünün hemen öncesinde başlıyor.

### Görülmemiş dönem: 2019 – Aralık 2026

Eşikler değiştirilmeden, sonradan indirilen Yahoo `^IXIC` verisiyle (24 Aralık 2026'ya kadar) denendi. 2019 sonrası kapanışlar FRED `NASDAQCOM` ile en çok %0,15 farklı. Son sütunlar 1972 – Ekim 1999.

| Kural | Yıllık getiri 2019–2026 | En büyük düşüş | Yıllık getiri 1972–1999 | En büyük düşüş |
|---|---|---|---|---|
| Al ve tut | %18,2 | −%36,4 | %12,1 | −%59,9 |
| Yalnız ana yön | %13,9 | −%20,3 | %11,8 | −%22,2 |
| Yalnız oynaklık | %9,2 | −%16,2 | %9,9 | −%62,0 |
| İkisi birden (Yüksek risk) | %15,4 | −%20,3 | %11,1 | −%62,0 |
| Herhangi biri (Dikkat) | %7,8 | −%16,2 | %10,7 | −%22,2 |

| Düşüş | Zirveden dibe | İlk alarm (zirveden) | Yüksek risk (zirveden) | İkisi de kapandı |
|---|---|---|---|---|
| 2020 | −%30,1 | 27 Şubat (−%12,7) | 9 Mart (−%19,0) | 1 Haziran 2020 |
| 2022 | −%36,4 | 16 Aralık 2021 (−%5,5) | 20 Ocak 2022 (−%11,9) | 8 Mart 2023 |
| 2025 | −%23,9 | 10 Mart (−%13,4) | 10 Mart (−%13,4) | 22 Mayıs 2025 |
| 2026 | −%18,1 (20 Kasım) | 5 Kasım (−%11,9) | 5 Kasım (−%11,9) | Hâlâ açık |

- Alarmda satmak düşüşü yarıya yakın azalttı ama her kuralda getiri al ve tutun altında kaldı.
- Yalnız oynaklık kuralının 1999–2018 üstünlüğü başka dönemlerde tekrarlanmadı: 1973–74 gibi yavaş çöküşte hiç korumadı. Ana yön ile birlikte kullanılması bu yüzden gerekli.
- "Yüksek risk" sonraki 3 ayda daha derin düşüşle birlikte görüldü (ortanca −%7,3, sakinde −%4,4). Tek başına "Dikkat" ise bu dönemde ayırt edici değildi (−%2,2).
- %3 bant yanlış geçişleri zaten süzüyor: 200 günlük ortalamanın ham geçişi 2019–2026'da 19 kez, bantlı alarm 5 kez açıldı. Kasım 2026'da ham geçiş 3 kez, bantlı alarm bir kez (5 Kasım) açıldı. Banda 3 ya da 5 günlük teyit eklemek 2019–2026'da en büyük düşüşü %20'den %27–30'a çıkardı, bu yüzden eklenmedi.

## Kaynaklar ne diyor

**Ana yön**
- S&P 500'de 1901–2012 arasında 10 aylık ortalama kuralı en büyük düşüşü %84'ten %42'ye indirdi ([Faber](https://trevcan.duckdns.org/files/trevor/papers/emintham-Papers/Faber-%20A%20Quantitative%20Approach%20to%20Tactical%20Asset%20Allocation.pdf)).
- SPY'de 1986–2026 arasında düşüş −%55'ten −%23'e indi, getiri de %11,4'ten %10,0'a indi ([testfol.io](https://testfol.io/blog/200-day-moving-average-leveraged-etfs)).
- %3 bant işlem sayısını 93'ten 13'e düşürdü ([TrendInvestorPro](https://trendinvestorpro.com/?p=28473)).
- Eleştiri: 1932'den sonra istatistiksel olarak anlamlı ek getiri yok ([Zakamulin özeti](https://www.cxoadvisory.com/technical-trading/long-run-moving-average-horse-race-for-timing-the-u-s-stock-market)). Tek hisselerde kural sık yanılıyor ([Philosophical Economics](https://www.philosophicaleconomics.com/?p=6785)); bu yüzden alarm endekste.

**Oynaklık ve VIX**
- SPY 2007–2026: oynaklığa göre pozisyon ayarlamak en büyük düşüşü −%56,5'ten −%38,6'ya indirdi, getiri benzer kaldı ([bağımsız deneme](https://github.com/darya-terani/vol-targeting)). Ek getiri iddiası tartışmalı ([Cederburg ve ark. 2020](https://www.lehigh.edu/~xuy219/research/COWY.pdf)).
- VIX 30–40 arasındayken S&P 500 sonraki 12 ayda ortalama %18 yükseldi, %84'ünde artıdaydı ([ChartingLens](https://chartinglens.com/blog/vix-levels-stock-market-returns)). Bu yüzden VIX 30'u geçince uygulama "panikle satma" der.
- VIX, 3 aylık VIX'in 1,10 katını aşınca sonraki 21 günün en kötü %5'i −%21,7 ve altıydı; bütün günlerde −%7,0 ([Marchesani](https://caiomarchesani.com/articles/vix-term-structure-inversions/)).

**Tek hisse**
- ABD hisseleri 1926–2016: zirveden %20 düşüşte satmak en kötü ayların ortalamasını −%16,8'den −%11,9'a indirdi, büyük şirket ağırlıklı aylık getiri %0,76'ya karşı %0,79 kaldı. Eşit ağırlıkta getiri düştü. Kuralda geri alım da var ([Dai tezi](https://core.ac.uk/download/519744872.pdf)).
- Hisselerin yaklaşık %54'ü eski zirvesine hiç dönmedi. En büyük düşüşü %50'nin altında kalanların %80'i, %70–75 olanların %62'si, %95'i aşanların %16'sı döndü ([Morgan Stanley](https://www.eatonvance.com/content/dam/im/assets/publication/thought-leadership/consilient-observer/article_drawdownsandrecoveries.pdf)).
- Bilanço gecelerinin %91'inde fiyat sıçradı; zarar durdur emri boşluğu engellemez ([arXiv 2601.08962](https://arxiv.org/pdf/2601.08962)). Asıl koruma pozisyonun büyüklüğü.

## Eklenmeyenler

- **RSI, MACD, Chandelier, O'Neil %7–8 alarmı:** kaybı azalttığına dair bağımsız kanıt bulunamadı. RSI, MACD ve iz süren stop Teknik durum sayfasında duruyor.
- **50/200 kesişimi:** ay sonu bakılan 200 günlük ortalamaya bir şey eklemiyor.
- **Hindenburg Omen, dağıtım günleri:** kanıt zayıf ya da satıcı kaynaklı.
- **Getiri eğrisi:** 72 stratejinin 67'sinde getiriyi düşürdü ([Fama-French 2019](https://www.pwlcapital.com/wp-content/uploads/2023/11/inverted-yield-curves-and-expected-stock-returns-july-28-2019.pdf)).

Kaynakların çoğu özet çıkaran bir araçla okundu; blog ve satıcı denemeleri hakemli değildir. Yatırım tavsiyesi değildir.
