import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { deleteEmployee, employeePatchBody, updateEmployee } from "@/lib/staff";

// Xodim profili: shaxsiy, ish va oylik ma'lumotlari, ish jadvali
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("employees.write");
    const { id } = await params;
    await updateEmployee(decodeURIComponent(id), employeePatchBody.parse(await req.json()), session);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}

// O'chirish - faqat tarixi yo'q (xato qo'shilgan) xodim; aks holda "Ishdan bo'shatish"
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("employees.write");
    const { id } = await params;
    await deleteEmployee(decodeURIComponent(id), session);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
