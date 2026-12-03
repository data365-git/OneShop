import { z } from "zod";
import { handleError, jsonErr, jsonOk, requireApiSession } from "@/lib/api";
import { applyAttendanceAction, getMyAttendance } from "@/lib/attendance";

const Body = z.object({ action: z.enum(["in", "pause", "resume", "out"]) });

/** O'z davomat holatim (xodimga bog'lanmagan bo'lsa - null) */
export async function GET() {
  try {
    const session = await requireApiSession();
    return jsonOk(await getMyAttendance(session.id));
  } catch (e) {
    return handleError(e);
  }
}

/** Keldim / tanaffus / davom etish / ketdim */
export async function POST(req: Request) {
  try {
    const session = await requireApiSession();
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return jsonErr("Noto'g'ri amal", 422, "VALIDATION");
    return jsonOk(await applyAttendanceAction(session.id, parsed.data.action));
  } catch (e) {
    return handleError(e);
  }
}
