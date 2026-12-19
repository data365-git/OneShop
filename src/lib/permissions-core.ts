// Ruxsatlar: katalog (sahifadagi matritsa), rol shablonlari va yakuniy
// ruxsatni hisoblash. Bazaga murojaat yo'q - testlanadi.
//
// Koddagi rol taqsimoti (`defaultPermissionsForRole`) - BOSHLANG'ICH qiymat.
// Bazada faqat undan FARQ saqlanadi (rolga yoki xodimga qo'shilgan / olib
// qo'yilgan ruxsat): koddagi taqsimot o'zgarsa, hech kim tegmagan joylar
// o'zi yangilanadi. Rahbarda ("*") hamma ruxsat bor va o'zgarmaydi - aks
// holda tizimni boshqaradigan odam qolmasligi mumkin.

import type { Role } from "@prisma/client";
import { CRM_ENABLED } from "./features";

export const ACCESS_ACTIONS = ["read", "write", "manage", "price_edit"] as const;
export type AccessAction = (typeof ACCESS_ACTIONS)[number];

export const ACCESS_ACTION_LABELS: Record<AccessAction, string> = {
  read: "Ko'rish",
  write: "O'zgartirish",
  manage: "Boshqarish",
  price_edit: "Narx o'zgartirish",
};

export interface AccessGroup {
  key: string;
  label: string;
  /** Katak - bitta ruxsat; izoh sahifada chiqadi */
  cells: Partial<Record<AccessAction, string>>;
}

/** Loyihadagi haqiqiy bo'limlar. Ruxsat nomi = `${key}.${action}` */
export const ACCESS_GROUPS: readonly AccessGroup[] = [
  { key: "dashboard", label: "Bosh sahifa", cells: { read: "Ko'rsatkichlar va grafiklar" } },
  {
    key: "orders",
    label: "Buyurtmalar",
    cells: { read: "Buyurtmalar ro'yxati va kartochkasi", write: "Buyurtma yaratish, tahrirlash, holatini o'zgartirish" },
  },
  { key: "pos", label: "Kassa (POS)", cells: { read: "Kassa sahifasi", write: "Kassada sotish" } },
  {
    key: "warehouse",
    label: "Ombor",
    cells: { read: "Qoldiqlar va harakatlar", write: "Kirim-chiqim, ko'chirish, mahsulot va retseptlar, omborlar" },
  },
  {
    key: "catalog",
    label: "Katalog",
    cells: {
      read: "Mahsulotlar katalogi",
      write: "Ishlab chiqarish bo'limi vazifalari",
      price_edit: "Mahsulot narxlarini o'zgartirish va minimal narxdan pastga sotishga ruxsat (rahbar)",
    },
  },
  { key: "clients", label: "Mijozlar", cells: { read: "Mijozlar ro'yxati va kartochkasi", write: "Kredit limiti va mijoz ma'lumotlari" } },
  // CRM yashirilgan (features.ts): matritsada ham ko'rinmaydi
  ...(CRM_ENABLED ? [{ key: "crm", label: "CRM (lidlar)", cells: { read: "Lidlar voronkasi" } }] : []),
  { key: "counterparties", label: "Kontragentlar", cells: { read: "Kontragentlar ro'yxati", write: "Qo'shish, tahrirlash, o'chirish" } },
  {
    key: "finance",
    label: "Moliya",
    cells: {
      read: "Tranzaksiyalar, hisoblar, byudjet va prognoz",
      write: "To'lov kiritish, tahrirlash, kategoriya va takroriy to'lovlar",
      manage: "Korzinani tozalash, balansni to'g'rilash, byudjetni tasdiqlash",
    },
  },
  { key: "employees", label: "Xodimlar", cells: { read: "Xodimlar, profil va davomat", write: "Xodim ma'lumoti, ishga olish va bo'shatish" } },
  { key: "payroll", label: "Oyliklar", cells: { read: "Oyliklar va xodim oyligi", write: "Oylik to'lash va tuzatish" } },
  {
    key: "tasks",
    label: "Vazifalar",
    cells: { read: "O'z vazifalari", write: "Vazifa yaratish va izoh yozish", manage: "Barcha bo'limlar vazifalari" },
  },
  { key: "reports", label: "Hisobotlar", cells: { read: "Hisobotlar sahifasi" } },
  {
    key: "settings",
    label: "Sozlamalar",
    cells: { read: "Sozlamalar sahifasi", write: "Foydalanuvchilar, omborlar, kategoriyalar, kurs, Telegram" },
  },
  {
    key: "delivery",
    label: "Mening yetkazishlarim",
    cells: { read: "Faqat o'ziga biriktirilgan yetkazishlar: manzil, telefon, xarita (summasiz)" },
  },
];

/**
 * Mayda (maxsus) ruxsatlar: alohida beriladi, odatda faqat rahbarga. `group.*`
 * ularni OCHMAYDI (masalan "finance.*" balansni to'g'rilashni bermaydi) -
 * har biri jadvalda alohida belgilanadi. Nomi `${bo'lim}.${amal}`.
 */
export interface SpecialPermission {
  perm: string;
  label: string;
  hint: string;
}
export const SPECIAL_PERMISSIONS: readonly SpecialPermission[] = [
  { perm: "catalog.price_edit", label: "Narxni o'zgartirish", hint: "Mahsulot narxini o'zgartirish (narx o'zgaruvchan bo'lsa faqat rahbar)" },
  { perm: "history.view", label: "Tarixni ko'rish", hint: "O'zgarishlar tarixi: buyurtma holatlari, narx tarixi, xavfsizlik jurnali" },
  { perm: "finance.delete_permanent", label: "Butunlay o'chirish", hint: "Korzinadan operatsiyani butunlay o'chirish va korzinani tozalash" },
  { perm: "finance.adjust", label: "Balansni to'g'rilash", hint: "Hisob balansini korrektirovka qilish" },
  { perm: "export.run", label: "Eksport", hint: "Ma'lumotni Excel/CSV ga yuklab olish" },
  { perm: "stages.manage", label: "Bosqichlarni boshqarish", hint: "Buyurtma bosqichlarini qo'shish, o'zgartirish, tartiblash" },
  { perm: "clients.assign", label: "Mijozni sotuvchiga biriktirish", hint: "Mijozning mas'ul sotuvchisini belgilash yoki almashtirish" },
];
const SPECIAL = new Set(SPECIAL_PERMISSIONS.map((x) => x.perm));
export function isSpecialPermission(p: string): boolean {
  return SPECIAL.has(p);
}

/** Katalogdagi barcha ruxsatlar */
export const ALL_PERMISSIONS: readonly string[] = [
  ...ACCESS_GROUPS.flatMap((g) => ACCESS_ACTIONS.filter((a) => g.cells[a] !== undefined).map((a) => `${g.key}.${a}`)),
  ...SPECIAL_PERMISSIONS.map((x) => x.perm),
];

const KNOWN = new Set(ALL_PERMISSIONS);
export function isKnownPermission(p: string): boolean {
  return KNOWN.has(p);
}

export function permissionLabel(p: string): string {
  const sp = SPECIAL_PERMISSIONS.find((x) => x.perm === p);
  if (sp) return sp.label;
  const [key, action] = p.split(".");
  const g = ACCESS_GROUPS.find((x) => x.key === key);
  const a = ACCESS_ACTION_LABELS[action as AccessAction];
  return g && a ? `${g.label}: ${a.toLowerCase()}` : p;
}

// ── Rollar ─────────────────────────────────────────────────────

/** Eski nomlar bitta asosiy rolga tegishli: ruxsat farqi shu rolda saqlanadi */
const CANONICAL: Partial<Record<Role, Role>> = {
  SUPER_ADMIN: "RAHBAR",
  SELLER: "SOTUVCHI",
  WAREHOUSE: "OMBORCHI",
  ACCOUNTANT: "BUXGALTER",
};
export function canonicalRole(role: Role): Role {
  return CANONICAL[role] ?? role;
}

/** Sahifada tahrirlanadigan rollar (Telegram rollari - web'ga kirmaydi) */
export const EDITABLE_ROLES: readonly Role[] = ["SOTUVCHI", "SEX_MUDIRI", "OMBORCHI", "BUXGALTER", "ADMIN", "MANAGER", "USER", "HAYDOVCHI"];

/**
 * Faqat O'Z mijozlarini ko'radigan rollar (server filtri, ERP.md 5.3):
 * sotuvchi va menejer. Egasiz mijozlar va boshqalarniki faqat rahbar/admin/buxgalterga.
 */
export function isOwnClientsRole(role: string | undefined | null): boolean {
  return role === "SOTUVCHI" || role === "SELLER" || role === "MANAGER";
}

/** Kuryer (haydovchi): faqat o'ziga biriktirilgan yetkazishlar, summasiz */
export function isCourierRole(role: string | undefined | null): boolean {
  return role === "HAYDOVCHI";
}

export function isFullAccess(perms: readonly string[]): boolean {
  return perms.includes("*");
}

/**
 * "finance.*" -> katalogdagi barcha finance.* ruxsatlari. Katalogda yo'q
 * aniq ruxsatlar (masalan telegram.read) o'zgarmay qoladi.
 */
export function expandPermissions(list: readonly string[]): string[] {
  if (isFullAccess(list)) return ["*"];
  const out = new Set<string>();
  for (const p of list) {
    if (p.endsWith(".*")) {
      const key = p.slice(0, -2);
      for (const q of ALL_PERMISSIONS) if (q.startsWith(`${key}.`) && !isSpecialPermission(q)) out.add(q);
    } else out.add(p);
  }
  return [...out].sort();
}

export interface PermissionOverride {
  permission: string;
  granted: boolean;
}

/** Shablon + farqlar. Rahbarga ta'sir qilmaydi */
export function applyOverrides(base: readonly string[], overrides: readonly PermissionOverride[]): string[] {
  const expanded = expandPermissions(base);
  if (isFullAccess(expanded)) return ["*"];
  const out = new Set(expanded);
  for (const o of overrides) {
    if (!isKnownPermission(o.permission)) continue;
    if (o.granted) out.add(o.permission);
    else out.delete(o.permission);
  }
  return [...out].sort();
}

/** Kerakli ro'yxatga yetish uchun shablondan farqlar (faqat katalogdagilar) */
export function diffOverrides(base: readonly string[], desired: readonly string[]): PermissionOverride[] {
  const from = new Set(expandPermissions(base));
  const to = new Set(desired.filter(isKnownPermission));
  const out: PermissionOverride[] = [];
  for (const p of ALL_PERMISSIONS) {
    if (to.has(p) && !from.has(p)) out.push({ permission: p, granted: true });
    if (!to.has(p) && from.has(p)) out.push({ permission: p, granted: false });
  }
  return out;
}

/** Rolning shabloni: koddagi + rolga berilgan farqlar */
export function rolePermissions(role: Role, roleOverrides: readonly PermissionOverride[]): string[] {
  return applyOverrides(defaultPermissionsForRole(role), roleOverrides);
}

/**
 * Xodimning yakuniy ruxsatlari. Maxsus rol bo'lsa - uning ro'yxati
 * (rol farqlari qo'llanmaydi), aks holda rol shabloni. Ustidan xodimning
 * shaxsiy istisnolari.
 */
export function effectivePermissions(input: {
  role: Role;
  customRolePermissions?: readonly string[] | null;
  roleOverrides: readonly PermissionOverride[];
  userOverrides: readonly PermissionOverride[];
}): string[] {
  const base = input.customRolePermissions
    ? [...input.customRolePermissions]
    : rolePermissions(input.role, input.roleOverrides);
  return applyOverrides(base, input.userOverrides);
}

export function defaultPermissionsForRole(role: Role): string[] {
  // Meetingdan (1:13:17 va 1:01:41): har rolga faqat kerakli bo'limlar
  // ko'rinishi kerak. Buxgalter'ga: mijozlar ro'yxati + moliya + hisobot.
  // Sotuvchi: buyurtma + mijoz + CRM + POS. Omborchi: ombor.
  switch (role) {
    // ── Bosh admin / Rahbar — barchasi ochiq ──
    case "SUPER_ADMIN":
    case "RAHBAR":
      return ["*"];

    // ── Legacy Admin — deyarli hammasi ochiq ──
    case "ADMIN":
      return [
        "dashboard.read",
        "orders.*", "pos.*",
        "warehouse.*", "catalog.*",
        "clients.*", "counterparties.*", ...(CRM_ENABLED ? ["crm.*"] : []),
        "finance.*", "employees.*", "payroll.*",
        "reports.*", "settings.*",
        "tasks.*",
        // mayda ruxsatlar: legacy admin avvalgidek ishlayveradi
        "catalog.price_edit", "history.view", "finance.delete_permanent", "finance.adjust",
        "export.run", "stages.manage", "clients.assign",
      ];

    case "MANAGER":
      return [
        "dashboard.read",
        "orders.*", "clients.*", "counterparties.read",
        "reports.read",
        "tasks.read", "tasks.write",
      ];

    // ── Sotuvchi ── buyurtmalar + mijoz + CRM (kanban) + kassa
    // Eslatma: CRM meeting stenogrammasida tilga olinmagan edi, shuning
    // uchun avval "crm.*" olib tashlangan edi — lekin keyinchalik lead
    // voronkasi (kanban) alohida biznes ehtiyoj sifatida talab qilindi,
    // shuning uchun qaytarildi.
    case "SOTUVCHI":
    case "SELLER":
      return [
        "dashboard.read",
        "orders.read", "orders.write",
        "pos.read", "pos.write",
        "clients.read", "clients.write",
        "counterparties.read",
        "catalog.read",
        ...(CRM_ENABLED ? ["crm.*"] : []),
        "tasks.read", "tasks.write",
      ];

    // ── Sex mudiri (Alisher aka) ── ishlab chiqarish + ombor + retseptlar
    case "SEX_MUDIRI":
      return [
        "dashboard.read",
        "orders.read", "orders.write",
        "warehouse.read", "warehouse.write",
        "catalog.read", "catalog.write",     // retsept (BOM)
        "employees.read",
        "tasks.read", "tasks.write",
      ];

    // ── Omborchi ── ombor + katalog + buyurtma (o'qish)
    case "OMBORCHI":
    case "WAREHOUSE":
      return [
        "dashboard.read",
        "warehouse.*", "catalog.read",
        "orders.read",
        "tasks.read", "tasks.write",
      ];

    // ── Buxgalter ── faqat moliya + kontragent + hisobot + mijoz ro'yxati
    // Meetingda aytilgan: unga ombor/buyurtma ko'rinmaydi.  Faqat mijozlar
    // ro'yxati (kim shot-faktura yopdi) + moliya + hisobot.
    case "BUXGALTER":
    case "ACCOUNTANT":
      return [
        "dashboard.read",
        "finance.*",
        "reports.*",
        "clients.read",           // mijozlar ro'yxati (shot-faktura status)
        "counterparties.read",
        "payroll.read",
        "export.run",             // moliya CSV eksporti (balans/butunlay o'chirish - faqat rahbar)
        "tasks.read", "tasks.write",
      ];

    // ── Tashqi (Telegram bot) — web'da hech narsa yo'q ──
    case "TAMINOTCHI":
    case "MIJOZ":
      return ["telegram.read"];

    // ── Haydovchi / kuryer ── web'da faqat "Mening yetkazishlarim" (summasiz); bot rolga qarab ishlaydi
    case "HAYDOVCHI":
      return ["delivery.read"];

    default:
      return ["dashboard.read", "tasks.read", "tasks.write"];
  }
}

