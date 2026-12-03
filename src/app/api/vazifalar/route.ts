import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { createTask, listTasks, taskCreateBody } from "@/lib/tasks";

// Vazifalar: ro'yxat (ko'ra oladiganlari) va yangi vazifa

export async function GET(req: Request) {
  try {
    const session = await requireApiPermission("tasks.read");
    const sp = new URL(req.url).searchParams;
    return jsonOk(
      await listTasks(session, {
        orderId: sp.get("orderId") || undefined,
        counterpartyId: sp.get("counterpartyId") || undefined,
      })
    );
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("tasks.write");
    const body = taskCreateBody.parse(await req.json());
    return jsonOk({ task: await createTask(body, session) });
  } catch (e) {
    return handleError(e);
  }
}
