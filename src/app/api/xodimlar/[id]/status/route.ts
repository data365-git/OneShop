import { z } from "zod";
import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { setEmployeeActive } from "@/lib/staff";

// Ishdan bo'shatish (akkaunt bloklanadi) yoki qaytarish
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("employees.write");
    const { id } = await params;
    const { active } = z.object({ active: z.boolean() }).parse(await req.json());
    await setEmployeeActive(decodeURIComponent(id), active, session);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
