// Mijozlarni rolga qarab cheklash (ERP.md 5.3): sotuvchi/menejer O'Z mijozlarini
// (ownerId = o'zi) va EGASIZ mijozlarni (ownerId = null, eski holat) ko'radi.
// Egasi bor mijoz faqat egasiga va rahbarga ko'rinadi - ma'lumot o'chmaydi,
// faqat ko'rinish. Filtr serverda (so'rovning where qismida).

import type { Prisma } from "@prisma/client";
import { ApiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { isFullAccess, isOwnClientsRole } from "@/lib/permissions-core";

type Who = { id: string; role?: string | null; permissions?: readonly string[] } | null;

/** Kassadagi umumiy "Mehmon" mijoz - tizim yozuvi, hamma sotuvchiga ochiq (qarzga sotilmaydi) */
export const WALK_IN_NAME = "Walk-in mijoz";

/**
 * Mijoz ro'yxatiga qo'shiladigan where: sotuvchi/menejer uchun `ownerId = men yoki egasiz`.
 * `withWalkIn` - tanlagichlar (kassa, buyurtma) uchun Mehmon mijoz ham kiradi.
 */
export function clientScope(session: Who, opts?: { withWalkIn?: boolean }): Prisma.CounterpartyWhereInput {
  if (!session || !isOwnClientsRole(session.role)) return {};
  // Rahbar huquqli ("*") xodim cheklanmaydi (masalan maxsus rol)
  if (session.permissions && isFullAccess(session.permissions)) return {};
  // AND ichida: chaqiruvchi where dagi OR (qidiruv) bilan to'qnashmasin
  if (opts?.withWalkIn) return { AND: [{ OR: [{ ownerId: session.id }, { ownerId: null }, { name: WALK_IN_NAME, type: "CLIENT" }] }] };
  return { AND: [{ OR: [{ ownerId: session.id }, { ownerId: null }] }] };
}

export function isClientScoped(session: Who): boolean {
  return Object.keys(clientScope(session)).length > 0;
}

/** where ga sotuvchi filtrini AND bilan qo'shadi (where ichidagi OR bilan to'qnashmaydi) */
export function withClientScope(
  where: Prisma.CounterpartyWhereInput,
  session: Who,
  opts?: { withWalkIn?: boolean }
): Prisma.CounterpartyWhereInput {
  return isClientScoped(session) ? { AND: [where, clientScope(session, opts)] } : where;
}

/** Sessiya bu mijozni ko'ra oladimi (id bo'yicha). Mijoz bo'lmasa (xodim/ta'minotchi) - cheklov yo'q. */
export async function canSeeClient(session: Who, clientId: string): Promise<boolean> {
  if (!isClientScoped(session)) return true;
  const c = await prisma.counterparty.findFirst({
    where: { id: clientId, ...clientScope(session, { withWalkIn: true }) },
    select: { id: true },
  });
  if (c) return true;
  // Mijoz emas (masalan walk-in yoki boshqa tur) bo'lsa, cheklov mijozlarga tegishli
  const any = await prisma.counterparty.findUnique({ where: { id: clientId }, select: { type: true } });
  return !!any && any.type !== "CLIENT";
}

/** API uchun: ko'ra olmasa 403 (ID almashtirib o'qish/yozishdan himoya) */
export async function assertClientVisible(session: Who, clientId: string | null | undefined): Promise<void> {
  if (!clientId || !isClientScoped(session)) return;
  if (!(await canSeeClient(session, clientId))) {
    throw new ApiError("Bu mijoz sizga biriktirilmagan", 403, "NOT_YOUR_CLIENT");
  }
}
