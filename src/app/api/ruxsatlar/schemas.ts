import { z } from "zod";
import type { Role } from "@prisma/client";
import { ALL_ROLES } from "@/lib/staff";

export const roleParam = z.enum(ALL_ROLES as [Role, ...Role[]], { errorMap: () => ({ message: "Noma'lum rol" }) });
