import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { generateOrderNumber } from "@/lib/utils";
import { ReceiptDraftSchema, ReceiptPostSchema } from "@/lib/receipt-schema";
import { postStoredReceipt } from "@/lib/receipt-doc";

const Create = z.object({
  /** true - qoralama (ombor va moliyaga tegmaydi), false - darrov kirim qilish */
  draft: z.boolean().default(false),
  data: z.unknown(),
});

/** Qoralamalar ro'yxati (kirim ro'yxati tepasidagi blok) */
export async function GET(req: Request) {
  try {
    await requireApiPermission("warehouse.read");
    const status = new URL(req.url).searchParams.get("status") ?? "DRAFT";
    const rows = await prisma.stockReceipt.findMany({
      where: { status: status === "POSTED" ? "POSTED" : "DRAFT" },
      orderBy: { updatedAt: "desc" },
      take: 100,
    });
    return jsonOk({ receipts: rows });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const body = Create.parse(await req.json());
    if (body.draft) {
      const data = ReceiptDraftSchema.parse(body.data);
      let receipt = null;
      for (let attempt = 0; attempt < 5 && !receipt; attempt++) {
        try {
          receipt = await prisma.stockReceipt.create({
            data: {
              number: generateOrderNumber("KR"),
              status: "DRAFT",
              warehouseId: data.warehouseId || null,
              supplierId: data.supplierId || null,
              payload: data,
              createdById: session.id,
            },
          });
        } catch (e) {
          if ((e as { code?: string }).code !== "P2002" || attempt === 4) throw e;
        }
      }
      await prisma.log.create({
        data: { userId: session.id, screen: "/omborxona", action: "CREATE", description: `Kirim qoralamasi saqlandi: ${receipt!.number} (${data.lines.length} qator)` },
      });
      return jsonOk({ receipt });
    }
    const data = ReceiptPostSchema.parse(body.data);
    if (data.payment && (data.payment.amount > 0 || data.payment.extrasPaid)) await requireApiPermission("finance.write");
    const res = await postStoredReceipt(data, session.id, null);
    return jsonOk(res);
  } catch (e) {
    return handleError(e);
  }
}

export const dynamic = "force-dynamic";
