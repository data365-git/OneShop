import { z } from "zod";
import { handleError, jsonOk } from "@/lib/api";
import { requireAccessManager, setUserCustomRole } from "@/lib/permissions";

type Ctx = { params: Promise<{ id: string }> };

// Maxsus rol biriktirish (null - asosiy rolga qaytadi)
export async function PUT(req: Request, { params }: Ctx) {
  try {
    const actor = await requireAccessManager();
    const { customRoleId } = z.object({ customRoleId: z.string().min(1).nullable() }).parse(await req.json());
    await setUserCustomRole(decodeURIComponent((await params).id), customRoleId, actor);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
