import Link from "next/link";

const ITEMS = [
  { href: "/uyarilar", label: "Fiyat ve hedef uyarıları", sub: "Hisse, altın, coin ya da aile toplamı bir seviyeye gelince bildirim" },
  { href: "/rapor", label: "Aylık rapor", sub: "Ay sonu toplam, getiri, dağılım değişimi ve kişiler" },
  { href: "/risk", label: "Risk", sub: "Sağlık skoru, beta, yoğunluk, zirveden uzaklık" },
  { href: "/kurallar", label: "Kurallarım", sub: "Tek hisse, sektör, nakit, beta, zarar/kâr sınırların" },
  { href: "/simulator", label: "Karar Simülatörü", sub: "Satsam / alsam portföy riski nasıl değişir?" },
  { href: "/porttech", label: "Teknik durum", sub: "Trend puanı, Weinstein evresi, çıkış fiyatı" },
  { href: "/analiz", label: "Kişisel analiz", sub: "Claude'un yorumu ve Portföyüne sor" },
  { href: "/altin", label: "Altın", sub: "Çeyrek, gram, bilezik… güncel değer ve K/Z" },
  { href: "/fonlar", label: "Fonlar", sub: "TEFAS fonları ve fiyat güncelleme" },
  { href: "/kripto", label: "Kripto", sub: "Coinler (BTC, ETH, altın tether…), değer ve K/Z" },
  { href: "/bes", label: "Bireysel emeklilik", sub: "BES sözleşmeleri, katkı, devlet katkısı, hak ediş" },
  { href: "/hesaplar", label: "Hesaplar", sub: "Hesap ekle, sahipler, aile içi transfer" },
  { href: "/islemler", label: "İşlemler", sub: "Tüm kayıtlar, düzenleme ve silme" },
  { href: "/kapananlar", label: "Kapananlar", sub: "Tamamen satılmış pozisyonlar" },
  { href: "/yedekler", label: "Yedekler", sub: "Şimdi yedekle, indir, yedekten geri yükle" },
  { href: "/vergi", label: "Vergi dökümü", sub: "Kişi ve yıl bazında satışlar ve faiz, CSV" },
];

/** Mobil "Diğer" menüsü. */
export default function MorePage() {
  return (
    <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
      {ITEMS.map((i) => (
        <li key={i.href}>
          <Link href={i.href} className="block px-4 py-3">
            <span className="block font-medium">{i.label}</span>
            <span className="block text-sm text-muted">{i.sub}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
