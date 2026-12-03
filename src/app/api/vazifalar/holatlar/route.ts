import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { createStatus, statusCreateBody } from "@/lib/tasks";

// Doska ustunlari (holatlar)
export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("tasks.write");
    const body = statusCreateBody.parse(await req.json());
    return jsonOk({ status: await createStatus(body, session) });
  } catch (e) {
    return handleError(e);
  }
}
