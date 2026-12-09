import type { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { botConfigured } from "@/lib/two-factor";

export type TwoFactorMode = "off" | "pilot" | "all";

export interface SecuritySettingsView {
  mode: TwoFactorMode;
  pilotUserIds: string[];
  codeTtlMinutes: number;
  maxAttempts: number;
  lockMinutes: number;
  idleMinutes: number;
  foreignAlert: boolean;
  homeCountries: string[];
}

/** Qator yo'q bo'lsa. "all" = rahbardan boshqa hamma kod bilan kiradi. */
export const DEFAULT_SETTINGS: SecuritySettingsView = {
  mode: "all",
  pilotUserIds: [],
  codeTtlMinutes: 5,
  maxAttempts: 3,
  lockMinutes: 15,
  idleMinutes: 2880,
  foreignAlert: true,
  homeCountries: ["UZ"],
};

export const LIMITS = {
  codeTtlMinutes: [1, 30],
  maxAttempts: [1, 10],
  lockMinutes: [1, 1440],
  idleMinutes: [1, 10080],
} as const;

/**
 * Kod so'ralmaydigan rollar: Rahbar va Bosh administrator (barcha
 * ruxsatlar "*"). Hasana ERP'dagi Egasi (OWNER) bilan bir xil vazifa -
 * tizimni boshqaradigan odam hech qachon qulflanib qolmasin.
 */
export const EXEMPT_ROLES: readonly Role[] = ["RAHBAR", "SUPER_ADMIN"];

export function isExempt(role: Role) {
  return EXEMPT_ROLES.includes(role);
}

const g = globalThis as unknown as { oneshopSecSettings?: { at: number; value: SecuritySettingsView } | null };

export function invalidateSecuritySettings() {
  g.oneshopSecSettings = null;
}

export async function getSecuritySettings(): Promise<SecuritySettingsView> {
  const cached = g.oneshopSecSettings;
  if (cached && Date.now() - cached.at < 10_000) return cached.value;
  const row = await prisma.securitySettings.findUnique({ where: { id: 1 } });
  const value: SecuritySettingsView = row
    ? {
        mode: (["off", "pilot", "all"] as const).includes(row.mode as TwoFactorMode) ? (row.mode as TwoFactorMode) : "all",
        pilotUserIds: row.pilotUserIds,
        codeTtlMinutes: row.codeTtlMinutes,
        maxAttempts: row.maxAttempts,
        lockMinutes: row.lockMinutes,
        idleMinutes: row.idleMinutes,
        foreignAlert: row.foreignAlert,
        homeCountries: row.homeCountries,
      }
    : DEFAULT_SETTINGS;
  g.oneshopSecSettings = { at: Date.now(), value };
  return value;
}

/**
 * Shu xodimdan kod so'raladimi (botdan qat'i nazar)? Faqat Xavfsizlik
 * sahifasidagi rejim hal qiladi: Sinov rejimida tanlanmaganlar faqat parol
 * bilan kiradi.
 */
export function appliesTo(s: SecuritySettingsView, user: { id: string; role: Role }): boolean {
  if (s.mode === "all") return !isExempt(user.role);
  if (s.mode === "pilot") return s.pilotUserIds.includes(user.id);
  return false;
}

/**
 * Hozir kod kerakmi? Serverda bot tokeni bo'lmasa 2FA o'chiq hisoblanadi
 * (aks holda hech kim kira olmaydi).
 */
export async function twoFactorEnabledFor(user: { id: string; role: Role }): Promise<boolean> {
  const s = await getSecuritySettings();
  if (!appliesTo(s, user)) return false;
  if (!botConfigured()) {
    console.error("2FA YOQILGAN, LEKIN TWO_FA_BOT_TOKEN YO'Q - kod so'ralmayapti");
    return false;
  }
  return true;
}
