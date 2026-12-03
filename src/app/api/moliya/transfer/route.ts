import { z } from "zod";
import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { createPayments, logFinance } from "@/lib/finance";
import { transactionNumber } from "@/lib/finance-core";

// Hisoblar orasida pul ko'chirish (kartadan naqdga, naqddan bankka ...).
// Endi bitta TRANSFER yozuvi; valyutalari har xil bo'lsa - qabul qiluvchiga
// tushgan summa (targetAmount) kiritiladi.
const Body = z.object({
  fromAccountId: z.string().min(1),
  toAccountId: z.string().min(1),
  amount: z.number().positive(),
  targetAmount: z.number().positive().optional(),
  note: z.string().optional(),
});

export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("finance.write");
    const body = Body.parse(await req.json());
    const [p] = await createPayments(session.id, {
      kind: "TRANSFER",
      accountId: body.fromAccountId,
      targetAccountId: body.toAccountId,
      amount: body.amount,
      targetAmount: body.targetAmount,
      description: body.note?.trim() || undefined,
    });
    await logFinance(session.id, "CREATE", `Ko'chirish: ${transactionNumber(p.seq)} ${body.amount}`);
    return jsonOk({ success: true, payment: p });
  } catch (e) {
    return handleError(e);
  }
}
