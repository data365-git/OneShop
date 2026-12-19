// Katalog + qoldiq importi (Excel/CSV): sof qoidalar. Bazaga murojaat yo'q - testlanadi.
// Server shu funksiyalar bilan oldindan ko'rish ham, yozish ham qiladi (bir xil qoida).

import { validatePrices, type PriceMap } from "./product-prices-core";

export const MAX_IMPORT_ROWS = 2000;
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
export const IMPORT_LOT_PREFIX = "IMP:";

export type UnitKey = "DONA" | "METR" | "M2" | "MM" | "KG" | "LITR";
export type CurrencyKey = "UZS" | "USD" | "EUR" | "RUB";

export interface PriceTypeInfo {
  key: string;
  name: string;
}

export interface ExistingProduct {
  id: string;
  sku: string;
  name: string;
  baseCost: number | null;
  currency: CurrencyKey;
  lowStockThreshold: number;
  categoryId: string | null;
  prices: PriceMap;
}

export interface ImportContext {
  /** SKU (kichik harf) -> mavjud mahsulot */
  existing: Map<string, ExistingProduct>;
  /** Nom (kichik harf) -> SKU */
  namesToSku: Map<string, string>;
  /** Kategoriya nomi (kichik harf) -> id */
  categories: Map<string, string>;
  /** Ombor nomi (kichik harf) -> id */
  warehouses: Map<string, string>;
  priceTypes: PriceTypeInfo[];
  canEditPrices: boolean;
  defaultWarehouseId?: string | null;
  /** "productId|warehouseId" - shu juftlikka avval import qoldig'i yozilgan */
  importedStock: Set<string>;
}

export type RowAction = "create" | "update" | "unchanged" | "error";

export interface PlannedRow {
  row: number;
  sku: string;
  name: string;
  action: RowAction;
  errors: string[];
  warnings: string[];
  categoryId: string | null;
  unitType: UnitKey;
  baseCost: number | null;
  currency: CurrencyKey;
  lowStockThreshold: number | null;
  prices: PriceMap;
  qty: number | null;
  warehouseId: string | null;
  /** receive - kirim (lot) yoziladi; skip - avval yuklangan, qayta yozilmaydi */
  qtyAction: "receive" | "skip" | null;
  existingId: string | null;
}

export interface ImportPlan {
  fatal: string | null;
  rows: PlannedRow[];
  counts: { total: number; create: number; update: number; unchanged: number; error: number; stockLots: number };
  /** Fayldan topilgan ustunlar (foydalanuvchiga ko'rsatish uchun) */
  columns: string[];
  unknownColumns: string[];
}

const norm = (s: unknown) =>
  String(s ?? "")
    .toLowerCase()
    .replace(/[\u2018\u2019\u02bb\u02bc`'"]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const FIXED: Record<string, string[]> = {
  sku: ["sku", "artikul", "kod", "code", "shtrix kod", "shtrixkod"],
  name: ["nomi", "nom", "name", "mahsulot", "mahsulot nomi", "tovar", "наименование"],
  category: ["kategoriya", "category", "guruh", "turkum"],
  unit: ["birlik", "birligi", "unit", "olchov", "olchov birligi"],
  cost: ["tannarx", "cost", "tan narx"],
  currency: ["valyuta", "currency"],
  qty: ["qoldiq", "ostatok", "остаток", "miqdor", "qty", "soni"],
  warehouse: ["ombor", "warehouse", "sklad", "склад"],
  threshold: ["kam qoldiq", "kam qoldiq chegarasi", "chegara", "min qoldiq"],
};

/** Standart narx turi sinonimlari (kalit -> sarlavhalar) */
const PRICE_ALIASES: Record<string, string[]> = {
  DONA: ["dona narxi", "dona", "narx", "chakana", "chakana narx", "price"],
  ULGURJI: ["ulgurji", "ulgurji narxi", "optom", "optom narxi", "ulgurji optom"],
  KOCHA: ["kocha", "kocha narxi"],
  TANISH: ["tanish", "tanish narxi"],
  MINIMAL: ["minimal", "minimal narx", "min narx", "eng past narx"],
};

const UNIT_MAP: Record<string, UnitKey> = {
  dona: "DONA", dn: "DONA", sht: "DONA", шт: "DONA",
  metr: "METR", m: "METR", "p.m": "METR", pm: "METR",
  m2: "M2", "m²": "M2", kv: "M2", "kv m": "M2", "kv.m": "M2",
  mm: "MM",
  kg: "KG", kilogramm: "KG", kilo: "KG",
  litr: "LITR", l: "LITR", lt: "LITR",
};

const CUR_MAP: Record<string, CurrencyKey> = {
  uzs: "UZS", som: "UZS", sum: "UZS", "som uzs": "UZS",
  usd: "USD", "$": "USD", dollar: "USD",
  eur: "EUR", "€": "EUR", yevro: "EUR",
  rub: "RUB", "₽": "RUB", rubl: "RUB",
};

/** "1 200 000", "1,200.50", "12,5" -> son; bo'sh -> null; noto'g'ri -> "bad" */
export function parseNumber(v: unknown): number | null | "bad" {
  if (v == null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : "bad";
  let s = String(v).replace(/[\s\u00a0]/g, "");
  if (!s) return null;
  if (/^[-+]?\d+(\.\d+)?$/.test(s)) return Number(s);
  if (s.includes(",") && s.includes(".")) {
    // oxirgi belgi o'nlik ajratgich, qolgani ming ajratgich
    const dec = s.lastIndexOf(",") > s.lastIndexOf(".") ? "," : ".";
    const thou = dec === "," ? "." : ",";
    s = s.split(thou).join("").replace(dec, ".");
  } else if (s.includes(",")) {
    s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.split(",").join("") : s.replace(",", ".");
  }
  return /^[-+]?\d+(\.\d+)?$/.test(s) ? Number(s) : "bad";
}

export interface ColumnMap {
  fixed: Partial<Record<keyof typeof FIXED, number>>;
  prices: Record<string, number>; // narx turi kaliti -> ustun
  names: string[]; // tanilgan sarlavhalar
  unknown: string[];
}

export function mapColumns(header: unknown[], priceTypes: PriceTypeInfo[]): ColumnMap {
  const out: ColumnMap = { fixed: {}, prices: {}, names: [], unknown: [] };
  // Narx turi nomlari (sozlanadigan ro'yxat) ham sarlavha bo'ladi
  const priceNames = new Map<string, string>();
  for (const t of priceTypes) {
    for (const a of PRICE_ALIASES[t.key] ?? []) if (!priceNames.has(a)) priceNames.set(a, t.key);
    priceNames.set(norm(t.name), t.key);
    priceNames.set(norm(`${t.name} narxi`), t.key);
  }
  header.forEach((h, i) => {
    const n = norm(h);
    if (!n) return;
    let hit = false;
    for (const [k, list] of Object.entries(FIXED)) {
      if (list.includes(n) && out.fixed[k as keyof typeof FIXED] === undefined) {
        out.fixed[k as keyof typeof FIXED] = i;
        hit = true;
        break;
      }
    }
    if (!hit) {
      const pk = priceNames.get(n);
      if (pk && out.prices[pk] === undefined) hit = ((out.prices[pk] = i), true);
    }
    if (hit) out.names.push(String(h).trim());
    else out.unknown.push(String(h).trim());
  });
  return out;
}

const cell = (r: unknown[], i: number | undefined) => (i === undefined ? undefined : r[i]);
const text = (v: unknown) => (v == null ? "" : String(v).trim());

export function planImport(matrix: unknown[][], ctx: ImportContext): ImportPlan {
  const empty = (fatal: string): ImportPlan => ({
    fatal,
    rows: [],
    counts: { total: 0, create: 0, update: 0, unchanged: 0, error: 0, stockLots: 0 },
    columns: [],
    unknownColumns: [],
  });
  const rowsIn = matrix.filter((r) => r.some((c) => text(c) !== ""));
  if (rowsIn.length === 0) return empty("Fayl bo'sh");
  const cols = mapColumns(matrix[0] ?? [], ctx.priceTypes);
  if (cols.fixed.sku === undefined || cols.fixed.name === undefined) {
    return empty("Ustunlar topilmadi: kamida \"SKU\" va \"Nomi\" ustunlari kerak. Shablon faylni yuklab oling.");
  }
  const data = matrix.slice(1).map((r, i) => ({ r, row: i + 2 })).filter((x) => x.r.some((c) => text(c) !== ""));
  if (data.length === 0) return empty("Faylda ma'lumot qatorlari yo'q (faqat sarlavha)");
  if (data.length > MAX_IMPORT_ROWS) {
    return empty(`Fayl katta: ${data.length} qator (chegara ${MAX_IMPORT_ROWS}). Faylni bo'lib yuklang.`);
  }
  if (!ctx.canEditPrices && Object.keys(cols.prices).length > 0) {
    // narx ustunlari bor, lekin ruxsat yo'q: narxlar o'tkazib yuboriladi (ogohlantirish har qatorda)
  }

  const names = Object.fromEntries(ctx.priceTypes.map((t) => [t.key, t.name]));
  const seenSku = new Map<string, number>();
  const seenName = new Map<string, string>();
  const planned: PlannedRow[] = [];

  for (const { r, row } of data) {
    const errors: string[] = [];
    const warnings: string[] = [];
    const sku = text(cell(r, cols.fixed.sku));
    const name = text(cell(r, cols.fixed.name));
    if (!sku) errors.push("SKU bo'sh");
    if (!name) errors.push("Nomi bo'sh");

    const skuKey = sku.toLowerCase();
    if (sku) {
      const prev = seenSku.get(skuKey);
      if (prev) errors.push(`SKU faylda takrorlangan (${prev}-qatorda ham bor)`);
      else seenSku.set(skuKey, row);
    }
    const existing = sku ? ctx.existing.get(skuKey) : undefined;
    if (name) {
      const nk = name.toLowerCase();
      const inFile = seenName.get(nk);
      if (inFile && inFile !== skuKey) errors.push(`Nomi faylda boshqa SKU bilan takrorlangan: "${name}"`);
      else seenName.set(nk, skuKey);
      const dbSku = ctx.namesToSku.get(nk);
      if (dbSku && dbSku.toLowerCase() !== skuKey) errors.push(`Nomi bazada boshqa SKU (${dbSku}) bilan mavjud: "${name}"`);
    }

    // Birlik
    let unitType: UnitKey = "DONA";
    const unitRaw = text(cell(r, cols.fixed.unit));
    if (unitRaw) {
      const u = UNIT_MAP[norm(unitRaw)];
      if (u) unitType = u;
      else errors.push(`Birlik noma'lum: "${unitRaw}" (dona, metr, m2, mm, kg, litr)`);
    } else if (existing) {
      unitType = "DONA"; // mavjud mahsulot birligi o'zgartirilmaydi (updateda ishlatilmaydi)
    }

    // Valyuta
    let currency: CurrencyKey = existing?.currency ?? "UZS";
    const curRaw = text(cell(r, cols.fixed.currency));
    if (curRaw) {
      const c = CUR_MAP[norm(curRaw)] ?? (["UZS", "USD", "EUR", "RUB"].includes(curRaw.toUpperCase()) ? (curRaw.toUpperCase() as CurrencyKey) : null);
      if (c) currency = c;
      else errors.push(`Valyuta noma'lum: "${curRaw}" (UZS, USD, EUR, RUB)`);
    }

    // Kategoriya
    let categoryId: string | null = existing?.categoryId ?? null;
    const catRaw = text(cell(r, cols.fixed.category));
    if (catRaw) {
      const id = ctx.categories.get(catRaw.toLowerCase());
      if (id) categoryId = id;
      else warnings.push(`Kategoriya topilmadi: "${catRaw}" - kategoriyasiz yoziladi`);
    }

    const num = (idx: number | undefined, label: string): number | null => {
      const v = parseNumber(cell(r, idx));
      if (v === "bad") {
        errors.push(`${label}: son emas ("${text(cell(r, idx))}")`);
        return null;
      }
      if (v != null && v < 0) {
        errors.push(`${label}: manfiy bo'lishi mumkin emas`);
        return null;
      }
      return v;
    };
    const baseCost = num(cols.fixed.cost, "Tannarx");
    const threshold = num(cols.fixed.threshold, "Kam qoldiq chegarasi");
    const qty = num(cols.fixed.qty, "Qoldiq");

    // Narxlar
    const prices: PriceMap = {};
    let skippedPrices = false;
    for (const [key, idx] of Object.entries(cols.prices)) {
      const v = num(idx, names[key] ?? key);
      if (v == null || v === 0) continue;
      if (!ctx.canEditPrices) skippedPrices = true;
      else prices[key] = v;
    }
    if (skippedPrices) warnings.push("Narxlar o'tkazib yuborildi: narx o'zgartirish ruxsati yo'q (rahbar)");
    if (Object.keys(prices).length) {
      const merged = { ...(existing?.prices ?? {}), ...prices };
      const bad = validatePrices(merged, names);
      if (bad) errors.push(bad);
    }

    // Ombor va qoldiq
    let warehouseId: string | null = null;
    const whRaw = text(cell(r, cols.fixed.warehouse));
    if (whRaw) {
      warehouseId = ctx.warehouses.get(whRaw.toLowerCase()) ?? null;
      if (!warehouseId) errors.push(`Ombor topilmadi: "${whRaw}"`);
    } else warehouseId = ctx.defaultWarehouseId ?? null;
    let qtyAction: PlannedRow["qtyAction"] = null;
    if (qty != null && qty > 0) {
      if (!warehouseId && !whRaw) errors.push("Qoldiq bor, lekin ombor ko'rsatilmagan (faylda \"Ombor\" ustuni yoki yuklashda omborni tanlang)");
      else if (warehouseId) {
        if (unitType === "DONA" && !Number.isInteger(qty) && !existing) errors.push(`Qoldiq butun son bo'lsin (dona): ${qty}`);
        if (existing && ctx.importedStock.has(`${existing.id}|${warehouseId}`)) {
          qtyAction = "skip";
          warnings.push("Qoldiq avval yuklangan - qayta kirim qilinmadi (takroriy yuklash xavfsiz)");
        } else qtyAction = "receive";
      }
    }

    let action: RowAction = "error";
    if (errors.length === 0) {
      if (!existing) action = "create";
      else {
        if (name.toLowerCase() !== existing.name.toLowerCase()) warnings.push(`Nomi farq qiladi (bazada: "${existing.name}") - o'zgartirilmadi`);
        const costDiff = baseCost != null && baseCost !== existing.baseCost;
        const thrDiff = threshold != null && threshold !== existing.lowStockThreshold;
        const priceDiff = Object.entries(prices).some(([k, v]) => (existing.prices[k] ?? null) !== v);
        const catDiff = categoryId !== existing.categoryId;
        action = costDiff || thrDiff || priceDiff || catDiff || qtyAction === "receive" ? "update" : "unchanged";
      }
    }

    planned.push({
      row,
      sku,
      name,
      action,
      errors,
      warnings,
      categoryId,
      unitType,
      baseCost,
      currency,
      lowStockThreshold: threshold,
      prices,
      qty,
      warehouseId,
      qtyAction,
      existingId: existing?.id ?? null,
    });
  }

  const counts = {
    total: planned.length,
    create: planned.filter((p) => p.action === "create").length,
    update: planned.filter((p) => p.action === "update").length,
    unchanged: planned.filter((p) => p.action === "unchanged").length,
    error: planned.filter((p) => p.action === "error").length,
    stockLots: planned.filter((p) => p.action !== "error" && p.qtyAction === "receive").length,
  };
  return { fatal: null, rows: planned, counts, columns: cols.names, unknownColumns: cols.unknown };
}

/** Shablon fayl: sarlavha + 2 namunaviy qator */
export function templateMatrix(priceTypes: PriceTypeInfo[]): (string | number)[][] {
  const pt = priceTypes.map((t) => `${t.name} narxi`);
  const header = ["SKU", "Nomi", "Kategoriya", "Birlik", "Tannarx", "Valyuta", ...pt, "Qoldiq", "Ombor", "Kam qoldiq chegarasi"];
  const sample = (sku: string, name: string, cost: number, base: number, qty: number): (string | number)[] => [
    sku, name, "", "dona", cost, "UZS",
    ...priceTypes.map((t) => (t.key === "DONA" ? base : t.key === "ULGURJI" ? Math.round(base * 0.92) : t.key === "MINIMAL" ? Math.round(base * 0.85) : "")),
    qty, "", 5,
  ];
  return [header, sample("NAMUNA-1", "Namuna mahsulot 1", 80000, 100000, 20), sample("NAMUNA-2", "Namuna mahsulot 2", 45000, 60000, 0)];
}
