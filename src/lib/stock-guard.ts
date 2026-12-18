import { ApiError } from "@/lib/api";
import { findOverStock, overStockText, stockByProduct } from "@/lib/stock";
import type { Prisma } from "@prisma/client";

/**
 * Sotuv (chakana, ulgurji, kassa) omborda bor miqdordan ko'p bo'lolmaydi.
 * Ishlab chiqarish buyurtmasi bunga kirmaydi - u mahsulotni o'zi tayyorlaydi.
 */
export async function assertStockAvailable(
  db: Prisma.TransactionClient,
  lines: { catalogProductId: string; qty: number; name?: string }[]
) {
  const ids = [...new Set(lines.map((l) => l.catalogProductId).filter(Boolean))];
  if (ids.length === 0) return;
  const over = findOverStock(lines, await stockByProduct(db, ids));
  if (over.length > 0) throw new ApiError(overStockText(over), 409, "INSUFFICIENT_STOCK");
}
