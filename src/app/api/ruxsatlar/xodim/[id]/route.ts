import { z } from "zod";
import { handleError, jsonOk } from "@/lib/api";
import { requireAccessManager, resetUserOverrides, setUserOverride } from "@/lib/permissions";

type Ctx = { params: Promise<{ id: string }> };

// Bitta katak: granted true/false - istisno, null - rol bo'yicha
export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const actor = await requireAccessManager();
    const id = decodeURIComponent((await params).id);
    const body = z.object({ permission: z.string().min(1).max(60), granted: z.boolean().nullable() }).parse(await req.json());
    await setUserOverride(id, body.permission, body.granted, actor);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}

// Barcha shaxsiy istisnolarni olib tashlash
export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const actor = await requireAccessManager();
    await resetUserOverrides(decodeURIComponent((await params).id), actor);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
