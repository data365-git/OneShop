import type { OrderStatus } from "@prisma/client";

// Buyurtma bosqichlari ranglari - tokenga o'xshash kalitlar (hex yozilmaydi).
// Klasslar to'liq yozilgan, shunda Tailwind ularni topadi.
export const ORDER_STAGE_COLORS = ["slate", "blue", "amber", "violet", "emerald", "rose"] as const;
export type OrderStageColor = (typeof ORDER_STAGE_COLORS)[number];

export const ORDER_STAGE_COLOR_STYLE: Record<OrderStageColor, { name: string; border: string; dot: string }> = {
  slate: { name: "Kulrang", border: "border-l-slate-400", dot: "bg-slate-400" },
  blue: { name: "Ko'k", border: "border-l-blue-500", dot: "bg-blue-500" },
  amber: { name: "Sariq", border: "border-l-amber-500", dot: "bg-amber-500" },
  violet: { name: "Binafsha", border: "border-l-violet-500", dot: "bg-violet-500" },
  emerald: { name: "Yashil", border: "border-l-emerald-500", dot: "bg-emerald-500" },
  rose: { name: "Qizil", border: "border-l-rose-500", dot: "bg-rose-500" },
};

export function stageColor(key: string | null | undefined): OrderStageColor {
  return (ORDER_STAGE_COLORS as readonly string[]).includes(key ?? "") ? (key as OrderStageColor) : "slate";
}

/** Tizim ustunlarining standart tartibi va rangi (har bir OrderStatus uchun bitta) */
export const SYSTEM_STAGE_DEFAULTS: { status: OrderStatus; color: OrderStageColor }[] = [
  { status: "YANGI_SOROV", color: "slate" },
  { status: "MASLAHAT_BERILDI", color: "slate" },
  { status: "NARX_KELISHILDI", color: "blue" },
  { status: "BUYURTMA_OLINDI", color: "amber" },
  { status: "YETKAZILMOQDA", color: "blue" },
  { status: "YAKUNLANDI", color: "emerald" },
  { status: "PROPOSAL", color: "slate" },
  { status: "NEW", color: "slate" },
  { status: "PROCESSING", color: "amber" },
  { status: "READY", color: "blue" },
  { status: "DELIVERED", color: "emerald" },
  { status: "CANCELLED", color: "rose" },
];

export const MANUFACTURING_STATUSES: OrderStatus[] = ["PROPOSAL", "NEW", "PROCESSING", "READY", "DELIVERED"];

/** Sozlamalardagi guruh: ishlab chiqarish holatlari alohida, qolgani (bekor qilingan ham) "Savdo" */
export function stageGroupOf(status: OrderStatus): "SAVDO" | "ISHLAB" {
  return MANUFACTURING_STATUSES.includes(status) ? "ISHLAB" : "SAVDO";
}
