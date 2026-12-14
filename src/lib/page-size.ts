// Ro'yxat sahifalarida "Bir sahifada" sonini URL'dan o'qish (server tomonida).
// `size=all` - faqat Excel eksporti uchun: barcha qatorlarni olish, lekin qattiq
// qopqoq bilan (juda katta ro'yxat serverni yiqitmasin).

export const EXPORT_ALL_SIZE = 5000;

export function parsePageSize(raw: string | undefined | null, allowed: readonly number[], def: number): number {
  if (raw === "all") return EXPORT_ALL_SIZE;
  const n = Number(raw);
  return allowed.includes(n) ? n : def;
}
