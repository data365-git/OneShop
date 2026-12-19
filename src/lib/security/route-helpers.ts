import { getSession, type SessionUser } from "@/lib/auth";
import { ApiError, requireApiSession } from "@/lib/api";
import { isFullAccess } from "@/lib/permissions-core";

/** Kirgan xodim, faolliksiz qulfni TEKSHIRMASDAN (qulf oynasi API'lari uchun) */
export async function lockScreenSession(): Promise<SessionUser> {
  const s = await getSession();
  if (!s) throw new Error("UNAUTHORIZED");
  return s;
}

/**
 * Xavfsizlik boshqaruvi: faqat barcha ruxsatlarga ega rol (Rahbar, Bosh
 * administrator) - Hasana'dagi Egasi bilan bir xil.
 */
export async function requireSecurityAdmin(): Promise<SessionUser> {
  const s = await requireApiSession();
  if (!isFullAccess(s.permissions)) throw new ApiError("Ruxsat yo'q", 403, "FORBIDDEN");
  return s;
}

export function canManageSecurity(s: SessionUser | null): boolean {
  return !!s && isFullAccess(s.permissions);
}

/**
 * Xavfsizlik jurnalini (kim, qachon, qayerdan kirdi) ko'rish: rahbar yoki
 * "Tarixni ko'rish" (history.view) ruxsati berilgan xodim. Faqat o'qish -
 * qurilma bloklash va sozlamalar baribir faqat rahbarga.
 */
export function canViewJournal(s: SessionUser | null): boolean {
  return !!s && (isFullAccess(s.permissions) || s.permissions.includes("history.view"));
}

export async function requireJournalViewer(): Promise<SessionUser> {
  const s = await requireApiSession();
  if (!canViewJournal(s)) throw new ApiError("Ruxsat yo'q", 403, "FORBIDDEN");
  return s;
}
