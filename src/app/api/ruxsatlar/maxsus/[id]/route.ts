import { z } from "zod";
import { handleError, jsonOk } from "@/lib/api";
import { deleteCustomRole, requireAccessManager, updateCustomRole } from "@/lib/permissions";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const actor = await requireAccessManager();
    const body = z
      .object({ label: z.string().max(40).optional(), permissions: z.array(z.string()).max(200).optional() })
      .parse(await req.json());
    await updateCustomRole(decodeURIComponent((await params).id), body, actor);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}

export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const actor = await requireAccessManager();
    await deleteCustomRole(decodeURIComponent((await params).id), actor);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
