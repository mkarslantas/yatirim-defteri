# Yatırım Defteri: Yapım planı (konsey son hali, 3 Aralık 2026)

Konsey: mimari, finansal doğruluk, ürün ve bağımsız eleştirmen (4 Claude üyesi). Kaynak: `yatirim-defteri-spec/SPEC.md` ve seed dosyaları. Her adım GitHub'da `mkarslantas/yatirim-defteri` deposunda PR'lar halinde gelir ve `pnpm test` + `pnpm build` ile kapanır.

## Adım 1: Defter çekirdeği (internetsiz)
- Next.js iskeleti, şifreli giriş (§1), CI.
- Tam şema (§3) ve konseyin eklemeleri: tutarlar ondalık/tamsayı birimle; aynı gün işlem sırası için `seq`; temettü, stopaj, komisyon, faiz nakit tipleri; bölünme/sembol değişikliği tablosu; sahiplik paylarına geçerlilik tarihi; **her varlık sınıfı için açılış bakiyesi**; değişiklik kaydı.
- Saf hesap motoru: FIFO, nakit, kapsam toplama, transfer netleştirme, **mevduat faizi ve gram altın değerlemesi**, dönem performansı formülü (§4.1–4.4, §4.14–4.16).
- Sırayı koruyan seed aktarımı, **yedekleme ve geri yükleme testi**.
- **Kabul:** ADJUST öncesi nakit 20,20 $, ADJUST −0,20 $; gerçekleşen K/Z −1.789,21 $ (her satış kuruşa yuvarlanır); 14 açık pozisyon; §12 çoklu sahip testleri; −%20,82, sağlık skoru 40 ve stres testleri sabit girdili formül testi olarak.

## Adım 2: Fiyatlar ve günlük kullanılabilir hisse portföyü
- Yahoo sağlayıcısı (düzeltilmemiş kapanış, yedek sağlayıcıya hazır arayüz), sembol kontrolü, 28.08.2026'dan geçmiş doldurma, NY takvimi ve eksik gün telafili günlük kayıt.
- **Kapsam seçici (Ben · Eşim · Aile) ve ₺/$ anahtarı.**
- Hisse Portföyü (sade), İşlem Ekle, Nakit, İşlemlerim, Kapananlar, HTTPS üzerinden PWA.
- **Kabul:** ana sayfa canlı fiyatla açılır; 31.08 başlangıç değeri 220.786 $ ile karşılaştırılır; 9.696 $ açılış değeri sorusu gerçek kapanışlarla çözülüp belgelenir.

## Adım 3: Aile ve birikimler (Faz 7 öne alındı)
- Genel Bakış ana ekran (§9.0), Hesaplar sihirbazı ve aile içi transfer (§9.15), Mevduat (otomatik yenilemede net vade tutarı yeni anapara), Altın (ailenin kullandığı birimlerle), Fonlar elle fiyatla (§9.16–9.18).
- Vergi: **yalnız döküm/dışa aktarma** (FIFO eşleşmeleri, kur sütunları, maliyeti bilinmeyen lotlar işaretli). Vergi hesabı yok (§9.19).
- **Kabul:** eşin kendi mevduatını telefondan yardımsız girebilmesi; Aile toplamı ve dağılımı doğru.

## Adım 4: Risk, karar araçları ve Claude
- Önce risk ölçüleri ve sağlık skoru (§4.7–4.8), sonra Kurallarım, Simülatör, teknik motor ve Porttech (anlatısız).
- Claude: ekran görüntüsünden işlem ekleme (asla otomatik kaydetmez, §10) ve Kişisel analiz (§9.5), sayı doğrulayıcıyla (§7).

## Ertelenenler
Koruma/opsiyon zinciri (§9.9), opsiyon pozisyonları, PortNews, Porttech anlatıları, Karar Günlüğü, İşlem Öncesi Kontrol, Weinstein ve pivotlar, bildirimler (§9.13), FMP, TEFAS otomatik çekici, ⌘K ve kayan bant.

## Adım 1'den önce aileden beklenen kararlar
1. Fiziki altın var mı (çeyrek, yarım, tam, 22 ayar bilezik)? Gram/ons modeli bunları karşılamıyor.
2. 29.08 itibarıyla hisselerin gerçek alış tarihi ve maliyeti biliniyor mu?
3. Ana performans rakamı TL mi, USD mi?
4. Tek ortak şifre: ikiniz de her şeyi görürsünüz. Eşin onaylıyor mu?
5. Portföy verisinin Claude API'ye gönderilmesi uygun mu? Aylık bütçe?
6. Makine dışı yedek nereye gitsin (şifreli)?
7. Uygulama Mac mini'de mi, Debian sunucuda mı çalışacak? Eşin telefonu Tailscale'e eklenecek.

## Şartname sorunları ve konsey kararı
- Açılış değeri: seed giriş fiyatlarıyla 9.873,82 $, şartname 9.696 $. Kapanış fiyatı varsayımı Adım 2'de gerçek verilerle sınanacak, ayarlanabilir kalacak.
- 29.08.2026 cumartesi: ilk günlük kayıt 31.08 kapanışı.
- ADJUST dış akış sayılır, ama gerekçe alanı zorunlu.
- Altın: GC=F + makas ayarı + elle fiyat girme.
- Kur: her günlük kayıt hangi kuru kullandığını saklar; gece düzeltme işi.
