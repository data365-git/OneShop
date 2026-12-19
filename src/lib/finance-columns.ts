// Tranzaksiyalar jadvali ustunlari - server sahifa (⚙ menyusi) va klient
// jadval shu ro'yxatdan foydalanadi

export const COLUMN_KEYS = [
  "date",
  "amount",
  "dir",
  "category",
  "description",
  "account",
  "counterparty",
  "number",
  "receipt",
  "department",
  "responsible",
  "source",
  "project",
  "method",
  "usd",
  "currency",
  "status",
  "actions",
] as const;
export type ColumnKey = (typeof COLUMN_KEYS)[number];

export const COLUMN_LABEL: Record<ColumnKey, string> = {
  number: "Raqam",
  receipt: "Chek",
  date: "Sana va vaqt",
  dir: "Tur",
  category: "Kategoriya",
  description: "Izoh",
  account: "Hisob",
  counterparty: "Kontragent",
  department: "Bo'lim",
  responsible: "Kim (mas'ul)",
  source: "Manba",
  project: "Loyiha",
  method: "To'lov usuli",
  amount: "Summa",
  usd: "Dollar ekv.",
  currency: "Valyuta",
  status: "Holat",
  actions: "Amallar",
};

// Standart: Sana, Summa, Tur birinchi; Raqam va Holat sukut yashirin (⚙ orqali yoqiladi)
// Tor ekranda ham Summa ko'rinib tursin - kam ishlatiladiganlar
// yashirin, ⚙ → «Ustunlar» dan yoqiladi
const HIDDEN_BY_DEFAULT: ColumnKey[] = [
  "number",
  "status",
  "receipt",
  "department",
  "responsible",
  "source",
  "project",
  "method",
  "usd",
  "currency",
];

export const TX_COLUMNS = COLUMN_KEYS.map((key) => ({
  key,
  label: COLUMN_LABEL[key],
  hidden: HIDDEN_BY_DEFAULT.includes(key),
}));
