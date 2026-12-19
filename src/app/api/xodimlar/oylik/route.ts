import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { createPayroll, payrollBody } from "@/lib/staff";

// Oylik/avans to'lash. Har bir to'lov - PayrollAccrual qatori + unga bog'langan
// moliya operatsiyasi ("Oyliklar" kategoriyasi); hisob balansi moliya
// yordamchisi orqali o'zgaradi (hisobda mablag' yetmasa - 422).
export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("payroll.write");
    const body = payrollBody.parse(await req.json());
    const { accrual, warning } = await createPayroll(body, session);
    return jsonOk({ accrual, warning });
  } catch (e) {
    return handleError(e);
  }
}
