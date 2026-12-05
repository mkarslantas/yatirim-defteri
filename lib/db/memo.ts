import type { DB } from "./client";

type Store = { stamp: string; values: Map<string, unknown> };
const stores = new WeakMap<object, Store>();

/**
 * Veritabanının "sürüm damgası": bu bağlantıdan (total_changes) ya da başka bir süreçten (data_version,
 * örn. worker) herhangi bir yazma olunca değişir. İkisi de SQLite'ın sayaçlarıdır; okuması bedavadır.
 */
function stamp(db: DB): string {
  const c = db.$client;
  return `${c.pragma("data_version", { simple: true })}:${c.prepare("select total_changes()").pluck().get()}`;
}

/**
 * Yalnız veritabanına bağlı (saf) bir hesabın sonucunu, veritabanı değişene kadar saklar.
 * Sayfa her açıldığında fiyat defterini ve günlük serileri baştan kurmamak için: ₺/$ ya da kişi
 * değiştirirken veri değişmez, yalnız görünüm değişir.
 * Dönen değer paylaşılır: çağıran onu değiştirmemeli (gerekirse kopyasını alsın).
 */
export function memo<T>(db: DB, key: string, compute: () => T): T {
  // İşlem (transaction) içinde saklama yok: geri alınabilecek veriden sonuç saklanmasın
  if (!db.$client || db.$client.inTransaction) return compute();
  const s = stamp(db);
  let store = stores.get(db.$client);
  if (!store || store.stamp !== s) {
    store = { stamp: s, values: new Map() };
    stores.set(db.$client, store);
  }
  if (store.values.has(key)) return store.values.get(key) as T;
  const v = compute();
  // Hesap sırasında yazma olduysa (damga ilerlediyse) saklama: bir sonraki çağrı güncel veriyle kurar
  if (stamp(db) === s) store.values.set(key, v);
  return v;
}
