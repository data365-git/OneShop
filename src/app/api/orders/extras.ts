import { z } from "zod";
import { kindFromName, validateExpense } from "@/lib/order-expense";

/** Buyurtma xarajati (yaratish va tahrirlash uchun bir xil): tur, summa, kim to'laydi, kimga */
export const ExtraItem = z
  .object({
    /** Tahrirda: mavjud qator (Moliyaga yozilgan bo'lsa bog'liqligi saqlanadi) */
    id: z.string().min(1).optional(),
    name: z.string().trim().min(1),
    amount: z.number().min(0),
    paidBy: z.enum(["CLIENT", "COMPANY"]).default("CLIENT"),
    paidToId: z.string().min(1).nullable().optional(),
    paidToName: z.string().trim().max(120).nullable().optional(),
  })
  .superRefine((e, ctx) => {
    if (e.paidBy !== "COMPANY") return;
    const msg = validateExpense({ name: e.name, amount: e.amount, paidBy: e.paidBy, paidToName: e.paidToName });
    if (msg) ctx.addIssue({ code: "custom", message: msg, path: ["paidToName"] });
  });

export type ExtraItemInput = z.infer<typeof ExtraItem>;

/** DB ustunlari: kompaniya hisobida bo'lmasa "kimga" saqlanmaydi */
export function extraColumns(e: ExtraItemInput) {
  const company = e.paidBy === "COMPANY";
  return {
    name: e.name,
    kind: kindFromName(e.name),
    paidBy: e.paidBy,
    paidToId: company ? (e.paidToId ?? null) : null,
    paidToName: company ? (e.paidToName?.trim() || null) : null,
  };
}
