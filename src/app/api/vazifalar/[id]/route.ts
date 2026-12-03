import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { removeTask, taskDetail, taskPatchBody, updateTask } from "@/lib/tasks";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  try {
    const session = await requireApiPermission("tasks.read");
    const { id } = await params;
    return jsonOk(await taskDetail(id, session));
  } catch (e) {
    return handleError(e);
  }
}

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const session = await requireApiPermission("tasks.write");
    const { id } = await params;
    const body = taskPatchBody.parse(await req.json());
    return jsonOk({ task: await updateTask(id, body, session) });
  } catch (e) {
    return handleError(e);
  }
}

export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const session = await requireApiPermission("tasks.write");
    const { id } = await params;
    return jsonOk(await removeTask(id, session));
  } catch (e) {
    return handleError(e);
  }
}
