import { handleError, jsonOk, requireApiSession } from "@/lib/api";
import { hasPermission } from "@/lib/auth";
import { todayTasks } from "@/lib/tasks";

// "Bugungi vazifalaringiz" oynasi uchun
export async function GET() {
  try {
    const session = await requireApiSession();
    if (!hasPermission(session, "tasks.read")) return jsonOk({ tasks: [] });
    return jsonOk({ tasks: await todayTasks(session) });
  } catch (e) {
    return handleError(e);
  }
}
