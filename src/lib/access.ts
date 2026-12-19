// Kimga qaysi bo'lim ko'rinishini boshqarish
// Har bo'lim uchun kerakli ruxsat (permission) - sozlangan.
// Rahbar/Bosh admin doim "*" ga ega - barchasi ochiq.

import type { SessionUser } from "./auth";
import { hasPermission } from "./auth";
import { isCourierRole } from "./permissions-core";

// Sidebar menyu = permission
export interface NavGate {
  href: string;
  /** null - hammaga ochiq (masalan Sozlamalardagi o'z profili: parol, chiqish) */
  requires: string | null;
}

// Sidebar menyu turlarini permissionga bog'lash.
// Format: href → ruxsat (permission)
export const NAV_GATES: NavGate[] = [
  { href: "/", requires: "dashboard.read" },
  { href: "/buyurtmalar", requires: "orders.read" },
  { href: "/pos", requires: "pos.read" },
  { href: "/omborxona", requires: "warehouse.read" },
  { href: "/omborxona/prognoz", requires: "warehouse.read" },
  { href: "/omborxona/zakazlar", requires: "warehouse.read" },
  { href: "/katalog", requires: "catalog.read" },
  { href: "/filiallar", requires: "warehouse.read" },
  { href: "/mijozlar", requires: "clients.read" },
  { href: "/crm", requires: "crm.read" },
  { href: "/kontragentlar", requires: "counterparties.read" },
  { href: "/moliya", requires: "finance.read" },
  { href: "/moliya/tranzaksiyalar", requires: "finance.read" },
  { href: "/moliya/hisoblar", requires: "finance.read" },
  { href: "/moliya/qarzdorliklar", requires: "finance.read" },
  { href: "/moliya/korzina", requires: "finance.read" },
  { href: "/moliya/kategoriyalar", requires: "finance.read" },
  { href: "/moliya/bolimlar", requires: "finance.read" },
  { href: "/moliya/takroriy", requires: "finance.read" },
  { href: "/moliya/byudjet", requires: "finance.read" },
  { href: "/moliya/prognoz", requires: "finance.read" },
  { href: "/yetkazishlar", requires: "delivery.read" },
  { href: "/vazifalar", requires: "tasks.read" },
  { href: "/xodimlar", requires: "employees.read" },
  { href: "/xodimlar/davomat", requires: "employees.read" },
  { href: "/xodimlar/oylik", requires: "payroll.read" },
  { href: "/hisobotlar", requires: "reports.read" },
  // Aniqrog'i oldin turishi shart - canAccessPath birinchi mosini oladi
  { href: "/sozlamalar/ruxsatlar", requires: "settings.read" },
  // Xavfsizlik (2FA, qurilmalar, jurnal) - faqat barcha ruxsatlarga ega rol
  // (Rahbar, Bosh admin): katalogda yo'q ruxsat, shuning uchun faqat "*" o'tadi
  { href: "/sozlamalar/xavfsizlik/jurnal", requires: "history.view" },
  { href: "/sozlamalar/xavfsizlik", requires: "security.manage" },
  { href: "/sozlamalar/xavfsizlik/qurilmalar", requires: "security.manage" },
  { href: "/sozlamalar/xavfsizlik/jurnal", requires: "security.manage" },
  // Sozlamalar hammaga ochiq: ruxsati yo'qlarga faqat o'z profili (parol,
  // chiqish) ko'rinadi, tizim sozlamalari sahifaning o'zida yashiriladi
  { href: "/sozlamalar", requires: null },
];

// Barcha rollar uchun "dashboard.read", "clients.read" va shu kabi ruxsatlar
// alohida yozilmagan - quyidagi funksiya ularni permission wildcard bilan
// tekshiradi.
export function canAccessPath(user: SessionUser, pathname: string): boolean {
  // '*' - bosh admin/rahbar
  if (user.permissions.includes("*")) return true;

  // Kuryer: faqat "Mening yetkazishlarim" (+ o'z profili/paroli)
  if (isCourierRole(user.role)) {
    if (pathname === "/") return true; // bosh sahifa kuryerni "Mening yetkazishlarim" ga yo'naltiradi
    return ["/yetkazishlar", "/sozlamalar"].some((p) => pathname === p || pathname.startsWith(p + "/")) && !pathname.startsWith("/sozlamalar/ruxsatlar") && !pathname.startsWith("/sozlamalar/xavfsizlik");
  }

  // Aynan mos gate
  const gate = NAV_GATES.find(
    (g) => g.href === pathname || pathname.startsWith(g.href + "/")
  );
  if (!gate) return true; // gate belgilanmagan sahifa - hammaga ochiq

  return gate.requires === null || hasPermission(user, gate.requires);
}

// Sidebar filter uchun - foydalanuvchiga qaysi hrefs ochiq
export function allowedHrefs(user: SessionUser): Set<string> {
  const set = new Set<string>();
  // Kuryerga menyuda faqat "Mening yetkazishlarim"
  if (isCourierRole(user.role) && !user.permissions.includes("*")) {
    if (hasPermission(user, "delivery.read")) set.add("/yetkazishlar");
    return set;
  }
  for (const g of NAV_GATES) {
    // "Mening yetkazishlarim" - kuryerning bo'limi; rahbar menyusida ortiqcha
    if (g.href === "/yetkazishlar" && user.permissions.includes("*")) continue;
    if (g.requires === null || hasPermission(user, g.requires) || user.permissions.includes("*")) {
      set.add(g.href);
    }
  }
  return set;
}
