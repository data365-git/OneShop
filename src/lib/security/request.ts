import { cookies, headers } from "next/headers";
import { clientIpFromHeaders, trustedHops } from "./ip";

export const DEVICE_COOKIE = "oneshop_device";
/** Qurilma cookie'si 2 yil yashaydi - brauzer tozalanguncha */
export const DEVICE_COOKIE_MAX_AGE = 2 * 365 * 24 * 60 * 60;

export interface RequestContext {
  ip: string | null;
  userAgent: string | null;
  deviceKey: string | null;
}

export function validDeviceKey(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{20,64}$/.test(value);
}

/**
 * Proksi ortida mijoz IP (lib/security/ip.ts): TRUSTED_PROXY_HOPS berilsa -
 * ro'yxat oxiridan, aks holda birinchi ommaviy manzil (ichki IP o'tkazib yuboriladi).
 */
export function ipFromHeaders(h: Headers): string | null {
  return clientIpFromHeaders(h, trustedHops());
}

/** Route handler / server komponentlar uchun. Hech qachon xato otmaydi. */
export async function requestContext(): Promise<RequestContext> {
  try {
    const h = await headers();
    const key = (await cookies()).get(DEVICE_COOKIE)?.value;
    return {
      ip: ipFromHeaders(h),
      userAgent: h.get("user-agent")?.slice(0, 300) ?? null,
      deviceKey: validDeviceKey(key) ? key : null,
    };
  } catch {
    return { ip: null, userAgent: null, deviceKey: null };
  }
}
