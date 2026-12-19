// Buyurtma xarajatlari: tur (Gruzchik/Montaj/Yetkazish...), kim to'laydi, kimga to'lanadi.

export const EXPENSE_KINDS = [
  { kind: "GRUZCHIK", label: "Gruzchik" },
  { kind: "MONTAJ", label: "Montaj" },
  { kind: "YETKAZISH", label: "Yetkazish" },
  { kind: "BOJXONA", label: "Bojxona xarajati" },
  { kind: "LOGISTIKA", label: "Logistika" },
  { kind: "QADOQLASH", label: "Qadoqlash" },
] as const;

export type ExpenseKind = (typeof EXPENSE_KINDS)[number]["kind"];
export type ExpensePayer = "CLIENT" | "COMPANY";

export const EXPENSE_TYPE_NAMES: string[] = EXPENSE_KINDS.map((k) => k.label);

export const payerLabel: Record<ExpensePayer, string> = {
  CLIENT: "Mijoz zimmasida",
  COMPANY: "Kompaniya hisobiga",
};

/** Xarajat nomidan turini topadi (eski yozuvlarda faqat nom bor) */
export function kindFromName(name: string): ExpenseKind | null {
  const n = name.trim().toLowerCase();
  return EXPENSE_KINDS.find((k) => k.label.toLowerCase() === n)?.kind ?? null;
}

export function kindLabel(kind: string | null | undefined, fallback: string): string {
  return EXPENSE_KINDS.find((k) => k.kind === kind)?.label ?? fallback;
}

/** Xarajat qatorini tekshiradi; xato bo'lsa matn, aks holda null */
export function validateExpense(e: { name: string; amount: number; paidBy: ExpensePayer; paidToName?: string | null }): string | null {
  if (!e.name.trim()) return "Xarajat turini tanlang";
  if (!(e.amount > 0)) return `"${e.name}": summa noldan katta bo'lishi kerak`;
  if (e.paidBy === "COMPANY" && !(e.paidToName ?? "").trim()) {
    return `"${e.name}": kompaniya hisobidan to'lansa, kimga to'langani (ism) majburiy`;
  }
  return null;
}

/** Moliyaga yozish mumkinmi: kompaniya hisobida, hali yozilmagan */
export function canBookExpense(e: { paidBy: string; expensePaymentId: string | null }): boolean {
  return e.paidBy === "COMPANY" && !e.expensePaymentId;
}
