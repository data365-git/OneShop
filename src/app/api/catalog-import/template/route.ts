import * as XLSX from "xlsx";
import { prisma } from "@/lib/prisma";
import { handleError, requireApiPermission } from "@/lib/api";
import { templateMatrix } from "@/lib/catalog-import-core";
import { loadPriceTypes } from "@/lib/product-prices";

/** ?format=csv | xlsx (sukut xlsx) */
export async function GET(req: Request) {
  try {
    await requireApiPermission("warehouse.write");
    const types = (await loadPriceTypes(prisma)).map((t) => ({ key: t.key, name: t.name }));
    const ws = XLSX.utils.aoa_to_sheet(templateMatrix(types));
    ws["!cols"] = templateMatrix(types)[0].map((h) => ({ wch: Math.max(12, String(h).length + 2) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Katalog");
    if (new URL(req.url).searchParams.get("format") === "csv") {
      const csv = "\uFEFF" + XLSX.utils.sheet_to_csv(ws);
      return new Response(csv, {
        headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="katalog-shablon.csv"' },
      });
    }
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
    return new Response(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="katalog-shablon.xlsx"',
      },
    });
  } catch (e) {
    return handleError(e);
  }
}
