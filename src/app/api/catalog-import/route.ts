import { prisma } from "@/lib/prisma";
import { ApiError, handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { applyPlan, fileHash, loadContext, readMatrix } from "@/lib/catalog-import";
import { planImport } from "@/lib/catalog-import-core";
import { canEditPrices } from "@/lib/product-prices";

export const maxDuration = 120;

/** Import tarixi (oxirgi 20 ta) */
export async function GET() {
  try {
    await requireApiPermission("warehouse.write");
    const batches = await prisma.importBatch.findMany({
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, fileName: true, status: true, summary: true, createdAt: true, undoneAt: true },
    });
    return jsonOk({ batches });
  } catch (e) {
    return handleError(e);
  }
}

/**
 * multipart: file, mode = "preview" | "apply", warehouseId (ixtiyoriy).
 * preview - hech narsa yozilmaydi, qator bo'yicha reja qaytadi.
 * apply - server faylni QAYTA tekshiradi (klient rejasiga ishonmaydi) va xatosiz qatorlarni yozadi.
 */
export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new ApiError("Fayl tanlanmagan", 422, "VALIDATION");
    const mode = form.get("mode") === "apply" ? "apply" : "preview";
    const wh = String(form.get("warehouseId") ?? "") || null;
    if (wh && !(await prisma.warehouse.findFirst({ where: { id: wh, isActive: true }, select: { id: true } }))) {
      throw new ApiError("Ombor topilmadi", 422, "VALIDATION");
    }
    const buf = Buffer.from(await file.arrayBuffer());
    const matrix = readMatrix(buf, file.name);
    const ctx = await loadContext(prisma, { canEditPrices: canEditPrices(session), defaultWarehouseId: wh });
    const plan = planImport(matrix, ctx);
    if (plan.fatal) throw new ApiError(plan.fatal, 422, "IMPORT_FILE");

    const hash = fileHash(buf);
    const same = await prisma.importBatch.findFirst({
      where: { fileHash: hash, status: "APPLIED" },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    const sameFileNote = same ? `Bu fayl ${same.createdAt.toISOString().slice(0, 10)} kuni yuklangan. Qayta yuklash xavfsiz: o'zgarmagan qatorlar va qoldiq qayta yozilmaydi.` : null;

    if (mode === "preview") return jsonOk({ plan, sameFileNote });
    if (plan.counts.create + plan.counts.update === 0) {
      return jsonOk({ plan, sameFileNote, result: null, message: "Yozadigan o'zgarish yo'q" });
    }
    const result = await applyPlan(prisma, plan, { fileName: file.name, hash, userId: session.id });
    return jsonOk({ plan, sameFileNote, result });
  } catch (e) {
    return handleError(e);
  }
}
