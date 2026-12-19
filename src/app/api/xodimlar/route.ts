import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { createEmployee, employeeCreateBody } from "@/lib/staff";
import { duplicatePhoneResponse, findPhoneDuplicate } from "@/app/api/counterparties/phone-check";

// Yangi xodim (kontragent + xodim profili bitta tranzaksiyada). Huquq: employees.write
export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("employees.write");
    const body = employeeCreateBody.parse(await req.json());
    const dup = await findPhoneDuplicate(body.phone, "EMPLOYEE");
    if (dup) return duplicatePhoneResponse(dup, "EMPLOYEE");
    const party = await createEmployee(body, session);
    return jsonOk({ party });
  } catch (e) {
    return handleError(e);
  }
}
