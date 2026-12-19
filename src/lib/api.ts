import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { getSession, hasPermission, type SessionUser } from "./auth";
import { securityState } from "./security/service";

export function jsonOk<T>(data: T, init?: ResponseInit) {
  return NextResponse.json({ ok: true, data }, init);
}

export function jsonErr(
  message: string,
  status = 400,
  code?: string,
  extra?: Record<string, unknown>
) {
  return NextResponse.json(
    { ok: false, error: { message, code, ...extra } },
    { status }
  );
}

/** Foydalanuvchiga ko'rsatiladigan xato (status va kod bilan) */
export class ApiError extends Error {
  constructor(
    message: string,
    public status = 400,
    public code?: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function handleError(e: unknown) {
  if (e instanceof ApiError) {
    return jsonErr(e.message, e.status, e.code);
  }
  if (e instanceof ZodError) {
    // Xato yagona field bo'lsa, uni foydalanuvchiga tushunarli qilib chiqarish
    const first = e.issues[0];
    const field = first?.path?.join(".") || "";
    const detail = first?.message || "";
    const message = field
      ? `Validatsiya xatosi: "${field}" - ${detail}`
      : `Validatsiya xatosi: ${detail}`;
    return jsonErr(message, 422, "VALIDATION", { issues: e.issues });
  }
  // Prisma xatolari - foydalanuvchiga xom texnik matn emas, tushunarli gap
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === "P2002") {
      const target = (e.meta?.target as string[] | string | undefined) ?? "";
      const field = Array.isArray(target) ? target.join(", ") : target;
      return jsonErr(
        `Bunday qiymat allaqachon mavjud${field ? ` (${field})` : ""}`,
        409,
        "DUPLICATE"
      );
    }
    if (e.code === "P2003" || e.code === "P2014") {
      return jsonErr(
        "Bu yozuv boshqa ma'lumotlarga bog'langan (buyurtma, partiya, to'lov...), shuning uchun o'chirib bo'lmaydi. Uning o'rniga arxivlang (faol emas qiling).",
        409,
        "IN_USE"
      );
    }
    if (e.code === "P2025") {
      return jsonErr("Yozuv topilmadi (o'chirilgan bo'lishi mumkin)", 404, "NOT_FOUND");
    }
  }
  if (e instanceof Error && e.message === "UNAUTHORIZED") {
    return jsonErr("Avtorizatsiya talab qilinadi", 401, "UNAUTHORIZED");
  }
  if (e instanceof Error && e.message === "FORBIDDEN") {
    return jsonErr("Ruxsat yo'q", 403, "FORBIDDEN");
  }
  const msg = e instanceof Error ? e.message : "Server xatosi";
  console.error("[API]", e);
  return jsonErr(msg, 500, "INTERNAL");
}

export async function requireApiSession(): Promise<SessionUser> {
  const s = await getSession();
  if (!s) throw new Error("UNAUTHORIZED");
  if (s.mustChangePassword) {
    throw new ApiError("Avval vaqtinchalik parolni almashtiring", 403, "MUST_CHANGE_PASSWORD");
  }
  // Faolliksiz qulf: ma'lumot API'lari yangi Telegram kodigacha 423 qaytaradi
  // (qulf oynasi API'lari - /api/security/activity, reauth - getSession'dan foydalanadi)
  const st = await securityState(s.sid, s.id);
  if (st.reauthRequired) throw new ApiError("Qayta tasdiqlash kerak", 423, "REAUTH_REQUIRED");
  return s;
}

export async function requireApiPermission(perm: string): Promise<SessionUser> {
  const s = await requireApiSession();
  if (!hasPermission(s, perm)) throw new Error("FORBIDDEN");
  return s;
}
