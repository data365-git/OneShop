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
  isKnownPermission,
  rolePermissions,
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
    const re = new RegExp(`(?:requireApiPermission|hasPermission|has|requires:)\\s*\\(?\\s*(?:[a-zA-Z]+\\s*,\\s*)?"((?:${groups})\\.[a-z]+)"`, "g");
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
