import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { ReceiptPostSchema } from "@/lib/receipt-schema";
import { postStoredReceipt } from "@/lib/receipt-doc";

/** Qoralamani tasdiqlash ("Kirim qilish"): shu paytda ombor va moliyaga yoziladi */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const { id } = await params;
    const draft = await prisma.stockReceipt.findUnique({ where: { id } });
    if (!draft || draft.status !== "DRAFT") return jsonErr("Qoralama topilmadi yoki allaqachon kirim qilingan", 409, "INVALID_STATE");
    // Forma tahrirlangan bo'lishi mumkin: body'dagi qiymat ustun, bo'lmasa saqlangani
    let raw: unknown = draft.payload;
    try {
      const b = await req.json();
      if (b?.data) raw = b.data;
    } catch {
      // body yo'q - saqlangan qoralama
    }
    const data = ReceiptPostSchema.parse(raw);
    if (data.payment && (data.payment.amount > 0 || data.payment.extrasPaid)) await requireApiPermission("finance.write");
    return jsonOk(await postStoredReceipt(data, session.id, id));
  } catch (e) {
    return handleError(e);
  }
}
