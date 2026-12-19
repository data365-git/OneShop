import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { deletePayroll, payrollUpdateBody, updatePayroll } from "@/lib/staff";

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("payroll.write");
    const { id } = await params;
    const { warning } = await updatePayroll(id, payrollUpdateBody.parse(await req.json()), session);
    return jsonOk({ ok: true, warning });
  } catch (e) {
    return handleError(e);
  }
}

// Moliya operatsiyasi korzinaga o'tadi (tiklash mumkin), pul hisobga qaytadi
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("payroll.write");
    const { id } = await params;
    await deletePayroll(id, session);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
