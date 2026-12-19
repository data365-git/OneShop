import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { attendanceAdminBody, createAttendance } from "@/lib/attendance";

// Rahbar: istalgan xodimga davomat yozuvi qo'shish (unutilgan kun)
export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("employees.write");
    const body = attendanceAdminBody.parse(await req.json());
    return jsonOk({ attendance: await createAttendance(body, session) });
  } catch (e) {
    return handleError(e);
  }
}
