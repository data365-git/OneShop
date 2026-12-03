import { z } from "zod";
import { handleError, jsonOk } from "@/lib/api";
import { requireAccessManager, setRoleName } from "@/lib/permissions";
import { roleParam } from "../../../schemas";

type Ctx = { params: Promise<{ role: string }> };

// Rolning ko'rinadigan nomi; bo'sh yoki null - koddagi nomga qaytadi
export async function PUT(req: Request, { params }: Ctx) {
  try {
    const actor = await requireAccessManager();
    const role = roleParam.parse((await params).role);
    const { name } = z.object({ name: z.string().max(40).nullable() }).parse(await req.json());
    await setRoleName(role, name, actor);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
