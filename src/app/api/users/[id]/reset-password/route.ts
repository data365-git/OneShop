import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { resetPassword } from "@/lib/staff";

// Parolni tiklash: yangi vaqtinchalik parol (bir marta ko'rsatiladi)
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("settings.write");
    const { id } = await params;
    return jsonOk(await resetPassword(id, session));
  } catch (e) {
    return handleError(e);
  }
}
