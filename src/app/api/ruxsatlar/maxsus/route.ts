import { z } from "zod";
import { handleError, jsonOk } from "@/lib/api";
import { createCustomRole, requireAccessManager } from "@/lib/permissions";
import { roleParam } from "../schemas";

// Yangi maxsus rol: bo'sh yoki mavjud rolning nusxasi
export async function POST(req: Request) {
  try {
    const actor = await requireAccessManager();
    const body = z
      .object({
        label: z.string().max(40),
        copyFromRole: roleParam.nullable().optional(),
        copyFromCustomId: z.string().min(1).nullable().optional(),
      })
      .parse(await req.json());
    const role = await createCustomRole(body, actor);
    return jsonOk({ id: role.id });
  } catch (e) {
    return handleError(e);
  }
}
