import { z } from "zod";
import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { accountCreateBody, createAccount, linkAccount } from "@/lib/staff";

type Ctx = { params: Promise<{ id: string }> };

// Xodimga tizim akkaunti: yangisini ochish (vaqtinchalik parol bilan)
export async function POST(req: Request, { params }: Ctx) {
  try {
    const session = await requireApiPermission("settings.write");
    const { id } = await params;
    const body = accountCreateBody.omit({ employeeId: true }).parse(await req.json());
    return jsonOk(await createAccount({ ...body, employeeId: decodeURIComponent(id) }, session));
  } catch (e) {
    return handleError(e);
  }
}

// Mavjud akkauntni bog'lash yoki uzish (`userId: null`)
export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const session = await requireApiPermission("settings.write");
    const { id } = await params;
    const { userId } = z.object({ userId: z.string().min(1).nullable() }).parse(await req.json());
    await linkAccount(decodeURIComponent(id), userId, session);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
