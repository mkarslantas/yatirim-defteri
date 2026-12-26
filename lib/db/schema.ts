/**
 * Veri modeli (§3) + konsey eklemeleri.
 *
 * Kurallar:
 * - Para, adet, fiyat, oran: ondalık METİN olarak saklanır (REAL değil); hesap decimal.js ile yapılır.
 * - Sahip → Hesap → Kayıt. Kapsamlar sorgu anında kurulur.
 * - Bu şema ilk günden çoklu sahip ve çoklu varlığa hazırdır; sonraki fazlar yalnız ekran ekler.
 */
import { sql } from "drizzle-orm";
import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

const dec = (name: string) => text(name); // ondalık sayı metni, ör. "33.484117333"
const now = sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`;

export const owners = sqliteTable("owners", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  short: text("short").notNull(),
  color: text("color").notNull(),
  sort: integer("sort").notNull().default(0),
});

export const accounts = sqliteTable("accounts", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  kind: text("kind", { enum: ["BROKER_US", "BANK_DEPOSIT", "GOLD", "FUND", "BES", "CRYPTO", "CASH"] }).notNull(),
  currency: text("currency", { enum: ["USD", "TRY"] }).notNull(),
  institution: text("institution"),
  openedAt: text("opened_at").notNull(),
  closedAt: text("closed_at"),
  archived: integer("archived", { mode: "boolean" }).notNull().default(false),
});

/** Pay baz puanla (10.000 = %100) ve geçerlilik tarihiyle: pay değişikliği geçmişi yeniden yazmaz. */
export const accountOwners = sqliteTable(
  "account_owners",
  {
    accountId: text("account_id").notNull().references(() => accounts.id),
    ownerId: text("owner_id").notNull().references(() => owners.id),
    shareBp: integer("share_bp").notNull(),
    effectiveFrom: text("effective_from").notNull(),
  },
  (t) => [primaryKey({ columns: [t.accountId, t.ownerId, t.effectiveFrom] })],
);

export const pockets = sqliteTable("pockets", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  sort: integer("sort").notNull().default(0),
});

export const transactions = sqliteTable(
  "transactions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    accountId: text("account_id").notNull().references(() => accounts.id),
    date: text("date").notNull(),
    /** Aynı gün içindeki sıra (SELL→BUY sırası nakit için önemli). */
    seq: integer("seq").notNull(),
    ticker: text("ticker").notNull(),
    type: text("type", { enum: ["OPEN", "BUY", "SELL"] }).notNull(),
    qty: dec("qty").notNull(),
    price: dec("price").notNull(),
    fee: dec("fee").notNull().default("0"),
    pocketId: text("pocket_id").notNull().references(() => pockets.id),
    note: text("note"),
    /** OPEN lotlarının gerçek alış bilgisi biliniyorsa (vergi dökümü için). */
    origAcqDate: text("orig_acq_date"),
    origCost: dec("orig_cost"),
    /** İçe aktarmada tekrarı önleyen özet. */
    importHash: text("import_hash"),
    createdAt: text("created_at").notNull().default(now),
  },
  (t) => [
    index("tx_account_date").on(t.accountId, t.date, t.seq),
    uniqueIndex("tx_import_hash").on(t.importHash),
  ],
);

export const optionTrades = sqliteTable("option_trades", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  accountId: text("account_id").notNull().references(() => accounts.id),
  date: text("date").notNull(),
  underlying: text("underlying").notNull(),
  right: text("right", { enum: ["C", "P"] }).notNull(),
  side: text("side", { enum: ["BUY", "SELL_WRITE"] }).notNull(),
  strike: dec("strike").notNull(),
  expiry: text("expiry").notNull(),
  contracts: dec("contracts").notNull(),
  premium: dec("premium").notNull(),
  note: text("note"),
  pocketId: text("pocket_id").notNull().default("P5"),
});

export const cashMovements = sqliteTable(
  "cash_movements",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    accountId: text("account_id").notNull().references(() => accounts.id),
    date: text("date").notNull(),
    seq: integer("seq").notNull().default(0),
    type: text("type", {
      enum: [
        "DEPOSIT",
        "WITHDRAW",
        "ADJUST",
        "TRANSFER_IN",
        "TRANSFER_OUT",
        "DIVIDEND",
        "WITHHOLDING_TAX",
        "FEE",
        "INTEREST",
        "OPENING_BALANCE",
      ],
    }).notNull(),
    /** Pozitif; yalnız ADJUST işaretli olabilir. */
    amount: dec("amount").notNull(),
    currency: text("currency", { enum: ["USD", "TRY"] }).notNull(),
    transferGroupId: text("transfer_group_id"),
    /** Temettü/stopaj hangi hisseye ait. */
    ticker: text("ticker"),
    /** ADJUST için gerekçe zorunlu (uygulama katmanında denetlenir). */
    note: text("note"),
    /**
     * Bu hareketi doğuran işlem: alımın eksik nakdi için eklenen para yatırma ya da BES katkısının nakit
     * bacağı. İşlem silinir ya da değişirse hareket de birlikte silinir / güncellenir.
     */
    linkedTxId: integer("linked_tx_id"),
    createdAt: text("created_at").notNull().default(now),
  },
  (t) => [index("cash_account_date").on(t.accountId, t.date)],
);

export const deposits = sqliteTable("deposits", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  accountId: text("account_id").notNull().references(() => accounts.id),
  principal: dec("principal").notNull(),
  currency: text("currency", { enum: ["USD", "TRY"] }).notNull(),
  rateAnnual: dec("rate_annual").notNull(),
  withholdingRate: dec("withholding_rate").notNull(),
  dayCount: integer("day_count").notNull().default(365),
  startDate: text("start_date").notNull(),
  maturityDate: text("maturity_date").notNull(),
  autoRenew: integer("auto_renew", { mode: "boolean" }).notNull().default(false),
  status: text("status", { enum: ["ACTIVE", "MATURED", "BROKEN"] }).notNull().default("ACTIVE"),
  /** Kayıt başlamadan önce zaten var olan mevduat: açılış eklenen sayılır, nakitten düşülmez. */
  isOpening: integer("is_opening", { mode: "boolean" }).notNull().default(false),
  /** Önceki dönemden yenilendiyse. */
  renewedFromId: integer("renewed_from_id"),
  brokenDate: text("broken_date"),
  brokenAmount: dec("broken_amount"),
  note: text("note"),
});

export const fundPrices = sqliteTable(
  "fund_prices",
  {
    fundCode: text("fund_code").notNull(),
    date: text("date").notNull(),
    price: dec("price").notNull(),
    source: text("source", { enum: ["MANUAL", "TEFAS"] }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.fundCode, t.date] })],
);

export const fxRates = sqliteTable(
  "fx_rates",
  {
    pair: text("pair").notNull(),
    date: text("date").notNull(),
    rate: dec("rate").notNull(),
  },
  (t) => [primaryKey({ columns: [t.pair, t.date] })],
);

/** Elle girilen altın fiyatı (makas dahil banka/kuyumcu fiyatı) GC=F'yi ezebilir. */
export const goldPriceOverrides = sqliteTable(
  "gold_price_overrides",
  {
    unit: text("unit").notNull(),
    date: text("date").notNull(),
    priceTry: dec("price_try").notNull(),
  },
  (t) => [primaryKey({ columns: [t.unit, t.date] })],
);

export const accountSnapshots = sqliteTable(
  "account_snapshots",
  {
    date: text("date").notNull(),
    accountId: text("account_id").notNull().references(() => accounts.id),
    valueNative: dec("value_native").notNull(),
    currency: text("currency", { enum: ["USD", "TRY"] }).notNull(),
    cashNative: dec("cash_native").notNull(),
    netExternalFlowNative: dec("net_external_flow_native").notNull(),
    openingAddedNative: dec("opening_added_native").notNull(),
    /** Bu kayıtta kullanılan USDTRY kuru ve tarihi. */
    fxRate: dec("fx_rate"),
    fxDate: text("fx_date"),
    stalePrice: integer("stale_price", { mode: "boolean" }).notNull().default(false),
    /** Varlık sınıfı dağılımı JSON: {stock, gold, fund, deposit, cash} (hesap para biriminde) */
    partsJson: text("parts_json"),
    createdAt: text("created_at").notNull().default(now),
  },
  (t) => [primaryKey({ columns: [t.date, t.accountId] })],
);

export const benchmarks = sqliteTable("benchmarks", {
  date: text("date").primaryKey(),
  spxClose: dec("spx_close"),
  ndxClose: dec("ndx_close"),
  ixicClose: dec("ixic_close"),
  xauUsd: dec("xau_usd"),
  usdtry: dec("usdtry"),
});

/** close = düzeltilmemiş kapanış (değerleme için); adj_close yalnız getiri analizinde. */
export const priceBars = sqliteTable(
  "price_bars",
  {
    ticker: text("ticker").notNull(),
    date: text("date").notNull(),
    open: dec("open"),
    high: dec("high"),
    low: dec("low"),
    close: dec("close").notNull(),
    adjClose: dec("adj_close"),
    volume: dec("volume"),
  },
  (t) => [primaryKey({ columns: [t.ticker, t.date] })],
);

/** Bölünme, sembol değişikliği, bölünüp ayrılma: lot oynatmada uygulanır. */
export const corporateActions = sqliteTable("corporate_actions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  date: text("date").notNull(),
  ticker: text("ticker").notNull(),
  kind: text("kind", { enum: ["SPLIT", "RENAME", "SPINOFF"] }).notNull(),
  /** SPLIT: yeni/eski oran (ör. "10" = 10'a 1) */
  ratio: dec("ratio"),
  newTicker: text("new_ticker"),
  note: text("note"),
});

export const instruments = sqliteTable("instruments", {
  ticker: text("ticker").primaryKey(),
  assetClass: text("asset_class", { enum: ["EQUITY", "ETF", "GOLD", "FUND", "CRYPTO"] }).notNull(),
  currency: text("currency", { enum: ["USD", "TRY"] }).notNull(),
  name: text("name"),
  sector: text("sector"),
  industry: text("industry"),
  exchange: text("exchange"),
  themeId: text("theme_id"),
  tag: text("tag"),
  /** TEFAS fon türü: para piyasası, borçlanma araçları, hisse… */
  fundType: text("fund_type"),
});

export const themes = sqliteTable("themes", {
  id: text("id").primaryKey(),
  label: text("label").notNull(),
  color: text("color").notNull(),
});

export const sectorOverrides = sqliteTable("sector_overrides", {
  ticker: text("ticker").primaryKey(),
  sector: text("sector").notNull(),
});

export const rules = sqliteTable(
  "rules",
  {
    scope: text("scope").notNull(),
    key: text("key").notNull(),
    value: dec("value"),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  },
  (t) => [primaryKey({ columns: [t.scope, t.key] })],
);

export const decisions = sqliteTable("decisions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ownerId: text("owner_id").notNull().references(() => owners.id),
  date: text("date").notNull(),
  ticker: text("ticker").notNull(),
  kind: text("kind", { enum: ["BUY", "SELL", "WATCH"] }).notNull(),
  priceAtDecision: dec("price_at_decision").notNull(),
  reason: text("reason"),
  measuredAt: text("measured_at"),
  priceAfter30d: dec("price_after_30d"),
  outcome: text("outcome", { enum: ["HIT", "MISS", "FLAT"] }),
});

export const exitPlans = sqliteTable(
  "exit_plans",
  {
    ownerId: text("owner_id").notNull().references(() => owners.id),
    ticker: text("ticker").notNull(),
    stop: dec("stop"),
    target: dec("target"),
    note: text("note"),
  },
  (t) => [primaryKey({ columns: [t.ownerId, t.ticker] })],
);

export const analyses = sqliteTable("analyses", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  scope: text("scope").notNull(),
  createdAt: text("created_at").notNull().default(now),
  healthScore: integer("health_score"),
  payloadJson: text("payload_json").notNull(),
  narrativeMd: text("narrative_md"),
  label: text("label"),
});

export const porttechReports = sqliteTable("porttech_reports", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  date: text("date").notNull(),
  payloadJson: text("payload_json").notNull(),
  narrativeJson: text("narrative_json"),
  html: text("html"),
});

export const newsDigests = sqliteTable("news_digests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  date: text("date").notNull(),
  payloadJson: text("payload_json").notNull(),
});

export const aiUsage = sqliteTable(
  "ai_usage",
  {
    date: text("date").notNull(),
    feature: text("feature", { enum: ["ask", "analysis", "vision", "news", "porttech", "rapor"] }).notNull(),
    count: integer("count").notNull().default(0),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    /** Tahmini maliyet, ABD doları (fiyat tablosu lib/ai/client.ts) */
    costUsd: real("cost_usd").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.date, t.feature] })],
);

export const notifications = sqliteTable("notifications", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  createdAt: text("created_at").notNull().default(now),
  kind: text("kind").notNull(),
  title: text("title").notNull(),
  body: text("body"),
  read: integer("read", { mode: "boolean" }).notNull().default(false),
});

/**
 * Fiyat ve hedef uyarıları. `ticker`: Yahoo sembolü (THYAO.IS, NVDA, BTC-USD, USDTRY=X, GC=F),
 * fiziki altın birimi (XAU_GRAM, XAU_CEYREK…; TL) ya da `AILE_TOPLAM` (aile portföyü, TL).
 * `direction`: up = seviyeye çıkınca, down = seviyeye inince. Tetiklenince `triggeredAt` dolar ve
 * uyarı pasifleşir; "yeniden kur" ile temizlenir.
 */
export const priceAlerts = sqliteTable("price_alerts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  createdAt: text("created_at").notNull().default(now),
  ticker: text("ticker").notNull(),
  direction: text("direction", { enum: ["up", "down"] }).notNull(),
  level: dec("level").notNull(),
  /** Kurulduğu andaki fiyat (mesafe göstermek için) */
  basePrice: dec("base_price"),
  note: text("note"),
  triggeredAt: text("triggered_at"),
  triggeredPrice: dec("triggered_price"),
});

/** Telefona / tarayıcıya Web Push aboneliği (bildirim kutusundaki "Bu cihaza gönder"). */
export const pushSubscriptions = sqliteTable("push_subscriptions", {
  endpoint: text("endpoint").primaryKey(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  label: text("label"),
  createdAt: text("created_at").notNull().default(now),
});

export const watchlist = sqliteTable("watchlist", {
  ticker: text("ticker").primaryKey(),
  addedAt: text("added_at").notNull().default(now),
});

export const cache = sqliteTable("cache", {
  key: text("key").primaryKey(),
  valueJson: text("value_json").notNull(),
  expiresAt: text("expires_at").notNull(),
});

/** Değişiklik kaydı: işlem, nakit, mevduat ve pay düzenlemeleri öncesi/sonrası JSON ile. */
export const auditLog = sqliteTable("audit_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  at: text("at").notNull().default(now),
  tableName: text("table_name").notNull(),
  rowId: text("row_id").notNull(),
  action: text("action", { enum: ["INSERT", "UPDATE", "DELETE"] }).notNull(),
  beforeJson: text("before_json"),
  afterJson: text("after_json"),
  source: text("source").notNull(),
});

export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

/**
 * BES sözleşmesi (hesap türü BES). Birikim iki birimli "fon" olarak tutulur:
 * `BES:<hesap>:K` katılımcı (kendi katkın), `BES:<hesap>:D` devlet katkısı. Birim değeri
 * (fund_prices) her değer girişinde güncellenir; katkılar o günün birim değeriyle birim alır.
 */
export const besContracts = sqliteTable("bes_contracts", {
  accountId: text("account_id").primaryKey().references(() => accounts.id),
  /** Sisteme giriş tarihi: hak ediş ve stopaj buna göre */
  startDate: text("start_date").notNull(),
  /** Sahibin doğum yılı (56 yaş için); boşsa emeklilik koşulu hesaplanmaz */
  birthYear: integer("birth_year"),
  /** Aylık katkı payı (tek dokunuşla ödeme için) */
  monthlyAmount: dec("monthly_amount"),
  contractNo: text("contract_no"),
  /** Şirket dökümünün kapsadığı son gün: sonraki döküm bu günden sonrasını ekler */
  importedThrough: text("imported_through"),
  note: text("note"),
});

/** Birikim hedefleri (/hedefler). Tutarlar bugünün parasıyla; ilerleme seçilen birikimin değerinden okunur. */
export const goals = sqliteTable("goals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  createdAt: text("created_at").notNull().default(now),
  name: text("name").notNull(),
  icon: text("icon").notNull().default("target"),
  target: dec("target").notNull(),
  currency: text("currency", { enum: ["USD", "TRY"] }).notNull(),
  targetDate: text("target_date").notNull(),
  /** "family" ya da "owner:<id>" */
  scope: text("scope").notNull(),
  /** "all" ya da varlık sınıfı (stock, gold, bes…): hedefe sayılan birikim */
  basis: text("basis").notNull().default("all"),
  /** O birikimin yüzde kaçı bu hedefe ayrılmış (1–100) */
  sharePct: integer("share_pct").notNull().default(100),
  /** Planlanan aylık birikim (hedefin para biriminde) */
  monthly: dec("monthly").notNull().default("0"),
});
