import { z } from "zod";
import { handleError, jsonOk } from "@/lib/api";
import { requireAccessManager, resetRolePermissions, saveRolePermissions } from "@/lib/permissions";
import { roleParam } from "../../schemas";

type Ctx = { params: Promise<{ role: string }> };

// Rol shabloni: to'liq ro'yxat keladi, bazaga koddan farqi yoziladi
export async function PUT(req: Request, { params }: Ctx) {
  try {
    const actor = await requireAccessManager();
    const role = roleParam.parse((await params).role);
    const { permissions } = z.object({ permissions: z.array(z.string()).max(200) }).parse(await req.json());
    return jsonOk(await saveRolePermissions(role, permissions, actor));
  } catch (e) {
    return handleError(e);
  }
}

// Standartga qaytarish
export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const actor = await requireAccessManager();
    await resetRolePermissions(roleParam.parse((await params).role), actor);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
