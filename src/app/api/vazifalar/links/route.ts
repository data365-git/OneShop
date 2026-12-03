import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { searchLinks } from "@/lib/tasks";

// Vazifani bog'lash: buyurtma va kontragent qidiruvi
export async function GET(req: Request) {
  try {
    const session = await requireApiPermission("tasks.write");
    const q = new URL(req.url).searchParams.get("q") ?? "";
    return jsonOk({ items: await searchLinks(q, session) });
  } catch (e) {
    return handleError(e);
  }
}
