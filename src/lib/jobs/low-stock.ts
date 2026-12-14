// Kam qoldiq eslatmasi: qoldig'i chegaradan (CatalogProduct.lowStockThreshold)
// past mahsulotlar bo'lsa, ombor ruxsati bor xodimlarga kuniga bir marta
// bildirishnoma. Ichki rejalashtiruvchi har kuni 09:00 dan keyin chaqiradi.
import { lowStockProducts } from "@/lib/reports";
import { unitTypeLabel } from "@/lib/labels";
import { notifyUsersOncePerDay, usersWithPermission } from "./notify";

export const LOW_STOCK_TITLE = "Kam qoldiq";

export async function runLowStockJob(): Promise<{ products: number; notified: number }> {
  const low = await lowStockProducts();
  if (low.length === 0) return { products: 0, notified: 0 };
  const list = low
    .slice(0, 5)
    .map((p) => `${p.name}: ${+p.remaining.toFixed(2)} / ${p.threshold} ${unitTypeLabel[p.unitType]}`)
    .join("\n");
  const more = low.length > 5 ? `\nva yana ${low.length - 5} ta mahsulot` : "";
  const users = await usersWithPermission("warehouse.read");
  const notified = await notifyUsersOncePerDay(users, {
    type: "WARNING",
    title: LOW_STOCK_TITLE,
    body: `${low.length} ta mahsulot qoldig'i chegaradan past:\n${list}${more}`,
    link: "/omborxona?stock=low",
  });
  return { products: low.length, notified };
}
