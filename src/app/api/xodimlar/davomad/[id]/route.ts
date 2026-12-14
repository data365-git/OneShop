import { z } from "zod";
import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { attendanceAdminPatch, deleteAttendance, updateAttendance } from "@/lib/attendance";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("employees.write");
    const { id } = await params;
    const body = attendanceAdminPatch.parse(await req.json());
    return jsonOk({ attendance: await updateAttendance(id, body, session) });
  } catch (e) {
    return handleError(e);
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("employees.write");
    const { id } = await params;
    const { reason } = z.object({ reason: z.string().trim().max(300).optional() }).parse(await req.json().catch(() => ({})));
    await deleteAttendance(id, session, reason);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
