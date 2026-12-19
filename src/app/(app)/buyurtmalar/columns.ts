// Buyurtmalar jadvali ustunlari - server sahifa (⚙ menyusi) va klient jadval
// ikkalasi ham shu ro'yxatdan foydalanadi
export const ORDER_COLUMNS = [
  { key: "orderNumber", label: "Raqami" },
  { key: "createdAt", label: "Sana" },
  { key: "clientName", label: "Mijoz" },
  { key: "type", label: "Turi" },
  { key: "status", label: "Holat" },
  { key: "priority", label: "Ustuvorlik", hidden: true },
  { key: "total", label: "Summa" },
  { key: "paid", label: "To'langan" },
  { key: "debt", label: "Qarz" },
] as const;

export type OrderColumnKey = (typeof ORDER_COLUMNS)[number]["key"];

export const ORDER_SORTS = [
  { key: "new", label: "Avval yangilari" },
  { key: "old", label: "Avval eskilari" },
  { key: "upd", label: "Oxirgi o'zgargan" },
  { key: "sum_desc", label: "Summa: kattadan kichikka" },
  { key: "sum_asc", label: "Summa: kichikdan kattaga" },
];
