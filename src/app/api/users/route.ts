import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { accountCreateBody, createAccount } from "@/lib/staff";

// Yangi akkaunt: parolni server yaratadi va javobda bir marta qaytaradi
export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("settings.write");
    const body = accountCreateBody.parse(await req.json());
    return jsonOk(await createAccount(body, session));
  } catch (e) {
    return handleError(e);
  }
}
