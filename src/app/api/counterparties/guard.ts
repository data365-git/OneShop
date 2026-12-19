import type { CounterpartyType } from "@prisma/client";
import { hasPermission, type SessionUser } from "@/lib/auth";
import { requireApiSession } from "@/lib/api";

/**
 * Kontragentni o'zgartirish huquqi: umumiy `counterparties.write`, mijoz uchun
 * `clients.write`, xodim uchun `employees.write` ham yetadi.
 */
export function writeKeysFor(type: CounterpartyType | null | undefined): string[] {
  if (type === "CLIENT") return ["counterparties.write", "clients.write"];
  if (type === "EMPLOYEE") return ["counterparties.write", "employees.write"];
  return ["counterparties.write"];
}

export function canWriteParty(session: SessionUser | null, type: CounterpartyType | null | undefined): boolean {
  return writeKeysFor(type).some((k) => hasPermission(session, k));
}

export async function authorizePartyWrite(type: CounterpartyType | null | undefined): Promise<SessionUser> {
  const s = await requireApiSession();
  if (!canWriteParty(s, type)) throw new Error("FORBIDDEN");
  return s;
}
