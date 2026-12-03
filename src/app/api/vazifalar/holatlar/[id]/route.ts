import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { removeStatus, statusPatchBody, updateStatus } from "@/lib/tasks";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const session = await requireApiPermission("tasks.write");
    const { id } = await params;
    const body = statusPatchBody.parse(await req.json());
    return jsonOk({ status: await updateStatus(id, body, session) });
  } catch (e) {
    return handleError(e);
  }
}

export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const session = await requireApiPermission("tasks.write");
    const { id } = await params;
    return jsonOk(await removeStatus(id, session));
  } catch (e) {
    return handleError(e);
  }
}
