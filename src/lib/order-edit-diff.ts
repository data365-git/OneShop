// Buyurtma tahriri: maydon bo'yicha eski -> yangi (tahrir tarixi uchun). Sof funksiya.

export interface EditSnapshot {
  clientName: string;
  sellerName: string;
  priority: string;
  discountPercent: number;
  discountAmount: number;
  taxRate: number;
  total: number;
  note: string;
  items: { name: string; quantity: number; unitPrice: number }[];
  extras: { name: string; amount: number; paidBy: string; paidToName: string }[];
}

export interface FieldChange {
  field: string;
  label: string;
  from: string;
  to: string;
}

const nf = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 });
const fmt = (n: number) => nf.format(Math.round(n * 100) / 100);
const same = (a: number, b: number) => Math.abs(a - b) < 0.005;
const payerText = (p: string) => (p === "COMPANY" ? "kompaniya" : "mijoz");

export function diffOrderEdit(before: EditSnapshot, after: EditSnapshot): FieldChange[] {
  const out: FieldChange[] = [];
  const text = (field: string, label: string, a: string, b: string) => {
    if (a.trim() !== b.trim()) out.push({ field, label, from: a.trim() || "-", to: b.trim() || "-" });
  };
  const num = (field: string, label: string, a: number, b: number, suffix = "") => {
    if (!same(a, b)) out.push({ field, label, from: `${fmt(a)}${suffix}`, to: `${fmt(b)}${suffix}` });
  };

  text("client", "Mijoz", before.clientName, after.clientName);
  text("seller", "Sotuvchi", before.sellerName, after.sellerName);
  text("priority", "Ustuvorlik", before.priority, after.priority);
  num("discountPercent", "Chegirma (%)", before.discountPercent, after.discountPercent, "%");
  num("discountAmount", "Chegirma (summa)", before.discountAmount, after.discountAmount);
  num("taxRate", "QQS (%)", before.taxRate, after.taxRate, "%");
  text("note", "Izoh", before.note, after.note);

  const bItems = new Map(before.items.map((i) => [i.name, i]));
  const aItems = new Map(after.items.map((i) => [i.name, i]));
  for (const [name, b] of bItems) {
    const a = aItems.get(name);
    if (!a) {
      out.push({ field: "item", label: `Mahsulot olib tashlandi: ${name}`, from: `${fmt(b.quantity)} x ${fmt(b.unitPrice)}`, to: "-" });
      continue;
    }
    num("quantity", `Miqdor: ${name}`, b.quantity, a.quantity);
    num("unitPrice", `Narx: ${name}`, b.unitPrice, a.unitPrice);
  }
  for (const [name, a] of aItems) {
    if (!bItems.has(name)) {
      out.push({ field: "item", label: `Mahsulot qo'shildi: ${name}`, from: "-", to: `${fmt(a.quantity)} x ${fmt(a.unitPrice)}` });
    }
  }

  const bEx = new Map(before.extras.map((e) => [e.name, e]));
  const aEx = new Map(after.extras.map((e) => [e.name, e]));
  const exText = (e: { amount: number; paidBy: string; paidToName: string }) =>
    `${fmt(e.amount)} (${payerText(e.paidBy)}${e.paidToName ? `: ${e.paidToName}` : ""})`;
  for (const [name, b] of bEx) {
    const a = aEx.get(name);
    if (!a) out.push({ field: "extra", label: `Xarajat olib tashlandi: ${name}`, from: exText(b), to: "-" });
    else if (!same(a.amount, b.amount) || a.paidBy !== b.paidBy || a.paidToName !== b.paidToName) {
      out.push({ field: "extra", label: `Xarajat: ${name}`, from: exText(b), to: exText(a) });
    }
  }
  for (const [name, a] of aEx) {
    if (!bEx.has(name)) out.push({ field: "extra", label: `Xarajat qo'shildi: ${name}`, from: "-", to: exText(a) });
  }

  // Jami oxirida: asosiy natija
  num("total", "Jami", before.total, after.total);
  return out;
}

/** Qisqa matn: "jami 390 000 -> 195 000, chegirma (%) ..." */
export function summarizeChanges(changes: FieldChange[]): string {
  if (changes.length === 0) return "Tahrirlandi (o'zgarish yo'q)";
  return `Tahrirlandi: ${changes.map((c) => c.label.toLowerCase().startsWith("mahsulot ") || c.label.toLowerCase().startsWith("xarajat ") ? c.label : `${c.label.toLowerCase()} ${c.from} -> ${c.to}`).join("; ")}`;
}
