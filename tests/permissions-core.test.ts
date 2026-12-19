import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ACCESS_GROUPS,
  ALL_PERMISSIONS,
  EDITABLE_ROLES,
  applyOverrides,
  canonicalRole,
  defaultPermissionsForRole,
  diffOverrides,
  effectivePermissions,
  expandPermissions,
  isCourierRole,
  isFullAccess,
  isKnownPermission,
  isOwnClientsRole,
  isSpecialPermission,
  permissionLabel,
  rolePermissions,
  SPECIAL_PERMISSIONS,
} from "@/lib/permissions-core";

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

describe("katalog", () => {
  it("koddagi har bir tekshiruv katalogda bor (katak o'chirilsa - rostdan bloklaydi)", () => {
    const groups = ACCESS_GROUPS.map((g) => g.key).join("|");
    const re = new RegExp(`(?:requireApiPermission|hasPermission|has|requires:)\\s*\\(?\\s*(?:[a-zA-Z]+\\s*,\\s*)?"((?:${groups}|history|export|stages)\\.[a-z_]+)"`, "g");
    const used = new Set<string>();
    for (const f of walk(join(__dirname, "..", "src"))) {
      for (const m of readFileSync(f, "utf8").matchAll(re)) used.add(m[1]);
    }
    expect(used.size).toBeGreaterThan(20);
    const missing = [...used].filter((p) => !isKnownPermission(p));
    expect(missing).toEqual([]);
  });
  it("rollarning standart ruxsatlari katalogdan tashqariga chiqmaydi", () => {
    for (const role of EDITABLE_ROLES) {
      const extra = expandPermissions(defaultPermissionsForRole(role)).filter((p) => !isKnownPermission(p));
      expect(extra, role).toEqual([]);
    }
  });
  it("ruxsatlar takrorlanmaydi", () => {
    expect(new Set(ALL_PERMISSIONS).size).toBe(ALL_PERMISSIONS.length);
  });
});

describe("expandPermissions", () => {
  it("group.* ni ochadi, boshqalarini saqlaydi", () => {
    expect(expandPermissions(["finance.*", "orders.read", "telegram.read"])).toEqual([
      "finance.manage",
      "finance.read",
      "finance.write",
      "orders.read",
      "telegram.read",
    ]);
  });
  it("* - o'zgarmaydi", () => {
    expect(expandPermissions(["*", "orders.read"])).toEqual(["*"]);
  });
});

describe("farqlar", () => {
  it("diff + apply = kerakli ro'yxat", () => {
    const base = defaultPermissionsForRole("SOTUVCHI");
    const desired = ["dashboard.read", "orders.read", "finance.read", "tasks.read"];
    const diff = diffOverrides(base, desired);
    expect(diff).toContainEqual({ permission: "finance.read", granted: true });
    expect(diff).toContainEqual({ permission: "orders.write", granted: false });
    expect(applyOverrides(base, diff)).toEqual([...desired].sort());
  });
  it("o'zgarishsiz - farq yo'q", () => {
    const base = defaultPermissionsForRole("BUXGALTER");
    expect(diffOverrides(base, expandPermissions(base))).toEqual([]);
  });
  it("noma'lum ruxsat e'tiborsiz", () => {
    expect(applyOverrides(["orders.read"], [{ permission: "hack.all", granted: true }])).toEqual(["orders.read"]);
    expect(diffOverrides(["orders.read"], ["orders.read", "*"])).toEqual([]);
  });
  it("rahbarni o'zgartirib bo'lmaydi", () => {
    expect(rolePermissions("RAHBAR", [{ permission: "finance.read", granted: false }])).toEqual(["*"]);
    expect(
      effectivePermissions({ role: "SUPER_ADMIN", roleOverrides: [], userOverrides: [{ permission: "settings.write", granted: false }] })
    ).toEqual(["*"]);
  });
});

describe("effectivePermissions", () => {
  it("rol farqi + xodim istisnosi (istisno ustun)", () => {
    const p = effectivePermissions({
      role: "SOTUVCHI",
      roleOverrides: [{ permission: "finance.read", granted: true }],
      userOverrides: [
        { permission: "finance.read", granted: false },
        { permission: "reports.read", granted: true },
      ],
    });
    expect(p).not.toContain("finance.read");
    expect(p).toContain("reports.read");
    expect(p).toContain("orders.write");
  });
  it("maxsus rol - rol farqlari qo'llanmaydi", () => {
    const p = effectivePermissions({
      role: "SOTUVCHI",
      customRolePermissions: ["warehouse.read"],
      roleOverrides: [{ permission: "finance.read", granted: true }],
      userOverrides: [{ permission: "tasks.read", granted: true }],
    });
    expect(p).toEqual(["tasks.read", "warehouse.read"]);
  });
  it("eski rol nomlari asosiy rolga tegishli", () => {
    expect(canonicalRole("SELLER")).toBe("SOTUVCHI");
    expect(canonicalRole("SUPER_ADMIN")).toBe("RAHBAR");
    expect(canonicalRole("OMBORCHI")).toBe("OMBORCHI");
  });
});

describe("mayda (maxsus) ruxsatlar", () => {
  const NAMES = ["history.view", "finance.delete_permanent", "finance.adjust", "export.run", "stages.manage", "clients.assign"];
  it("narxni o'zgartirish katalogdagi ustun (catalog.price_edit) - mayda ro'yxatda takrorlanmaydi", () => {
    expect(isKnownPermission("catalog.price_edit")).toBe(true);
    expect(isSpecialPermission("catalog.price_edit")).toBe(false);
    expect(ALL_PERMISSIONS.filter((p) => p === "catalog.price_edit")).toHaveLength(1);
  });
  it("barcha mayda ruxsatlar katalogda va aniq nomda", () => {
    expect(SPECIAL_PERMISSIONS.map((x) => x.perm).sort()).toEqual([...NAMES].sort());
    for (const n of NAMES) {
      expect(isKnownPermission(n), n).toBe(true);
      expect(isSpecialPermission(n), n).toBe(true);
      expect(permissionLabel(n)).not.toBe(n);
    }
  });
  it("group.* mayda ruxsatni OCHMAYDI (finance.* balansni to'g'rilashni bermaydi)", () => {
    const p = expandPermissions(["finance.*", "catalog.*", "clients.*"]);
    expect(p).toContain("finance.manage");
    for (const n of NAMES) expect(p, n).not.toContain(n);
  });
  it("rahbar hammasiga ega, sotuvchi/omborchi/sex mudiri/buxgalter hech qaysisiga (buxgalter faqat eksport)", () => {
    const has = (role: Parameters<typeof rolePermissions>[0], perm: string) => {
      const p = rolePermissions(role, []);
      return isFullAccess(p) || p.includes(perm);
    };
    for (const n of NAMES) expect(has("RAHBAR", n), n).toBe(true);
    for (const role of ["SOTUVCHI", "SELLER", "OMBORCHI", "SEX_MUDIRI", "MANAGER", "HAYDOVCHI"] as const) {
      for (const n of NAMES) expect(has(role, n), `${role} ${n}`).toBe(false);
    }
    expect(NAMES.filter((n) => has("BUXGALTER", n))).toEqual(["export.run"]);
    // legacy admin avvalgidek ishlayveradi
    for (const n of NAMES) expect(has("ADMIN", n), `ADMIN ${n}`).toBe(true);
  });
  it("rahbar ruxsat bergan xodim: tarixni ko'radi, boshqa mayda ruxsat kelmaydi", () => {
    const p = effectivePermissions({
      role: "MANAGER",
      roleOverrides: [],
      userOverrides: [{ permission: "history.view", granted: true }],
    });
    expect(p).toContain("history.view");
    expect(p).not.toContain("finance.adjust");
    // ruxsat olib qo'yilsa yo'qoladi
    const q = applyOverrides(p, [{ permission: "history.view", granted: false }]);
    expect(q).not.toContain("history.view");
  });
  it("diffOverrides mayda ruxsatni ham ko'radi (rol saqlanganda yo'qolmaydi)", () => {
    const base = defaultPermissionsForRole("SOTUVCHI");
    const d = diffOverrides(base, [...expandPermissions(base), "clients.assign"]);
    expect(d).toEqual([{ permission: "clients.assign", granted: true }]);
  });
});

describe("kuryer (web) roli", () => {
  it("faqat yetkazishlar, summa/moliya/mijoz yo'q", () => {
    const p = expandPermissions(defaultPermissionsForRole("HAYDOVCHI"));
    expect(p).toEqual(["delivery.read"]);
    expect(p.some((x) => /^(finance|reports|clients|orders|payroll|warehouse|catalog)\./.test(x))).toBe(false);
  });
  it("kuryer rahbar ruxsatlari jadvalida tahrirlanadi, boshqa rollarda delivery.read yo'q", () => {
    expect(EDITABLE_ROLES).toContain("HAYDOVCHI");
    for (const role of ["SOTUVCHI", "OMBORCHI", "BUXGALTER", "SEX_MUDIRI", "MANAGER"] as const) {
      expect(expandPermissions(defaultPermissionsForRole(role))).not.toContain("delivery.read");
    }
    expect(isCourierRole("HAYDOVCHI")).toBe(true);
    expect(isCourierRole("SOTUVCHI")).toBe(false);
  });
});

describe("o'z mijozlarini ko'radigan rollar", () => {
  it("sotuvchi va menejer - ha; rahbar, admin, buxgalter, omborchi - yo'q", () => {
    for (const r of ["SOTUVCHI", "SELLER", "MANAGER"]) expect(isOwnClientsRole(r), r).toBe(true);
    for (const r of ["RAHBAR", "SUPER_ADMIN", "ADMIN", "BUXGALTER", "OMBORCHI", "SEX_MUDIRI", "HAYDOVCHI", undefined, null]) {
      expect(isOwnClientsRole(r as string | null | undefined), String(r)).toBe(false);
    }
  });
});
