// "Ruxsatlar" sahifasining server qismi: rol shablonlari, xodim istisnolari,
// maxsus rollar va rol nomlari. O'zgartirish - faqat rahbar ("*"): aks holda
// sozlamaga kirgan xodim o'ziga ruxsat qo'shib olishi mumkin bo'lardi.
// Sessiya ruxsatlari har so'rovda bazadan olinadi - o'zgarish darhol kuchga kiradi.

import type { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError, requireApiSession } from "@/lib/api";
import type { SessionUser } from "@/lib/auth";
import { roleLabel } from "@/lib/labels";
import {
  ALL_PERMISSIONS,
  EDITABLE_ROLES,
  applyOverrides,
  canonicalRole,
  defaultPermissionsForRole,
  diffOverrides,
  expandPermissions,
  isFullAccess,
  isKnownPermission,
  permissionLabel,
  rolePermissions,
} from "@/lib/permissions-core";

export async function requireAccessManager(): Promise<SessionUser> {
  const s = await requireApiSession();
  if (!isFullAccess(s.permissions)) throw new ApiError("Ruxsatlarni faqat rahbar o'zgartira oladi", 403, "OWNER_ONLY");
  return s;
}

async function log(actorId: string, action: "CREATE" | "UPDATE" | "DELETE", description: string) {
  await prisma.log.create({ data: { userId: actorId, screen: "/sozlamalar/ruxsatlar", action, description } });
}

// ── Rol nomlari ────────────────────────────────────────────────

/** Koddagi nomlar + rahbar bergan nomlar */
export async function getRoleLabels(): Promise<Record<Role, string>> {
  const rows = await prisma.roleName.findMany();
  const out = { ...roleLabel };
  for (const r of rows) out[r.role] = r.name;
  return out;
}

export async function setRoleName(role: Role, name: string | null, actor: SessionUser) {
  const clean = name?.trim() || null;
  if (clean && (clean.length < 2 || clean.length > 40)) throw new ApiError("Nom 2-40 belgi bo'lsin", 422);
  if (!clean || clean === roleLabel[role]) {
    await prisma.roleName.deleteMany({ where: { role } });
  } else {
    await prisma.roleName.upsert({ where: { role }, create: { role, name: clean }, update: { name: clean } });
  }
  await log(actor.id, "UPDATE", `Rol nomi: ${roleLabel[role]} -> ${clean ?? roleLabel[role]}`);
}

// ── Rol shablonlari ────────────────────────────────────────────

function assertEditableRole(role: Role) {
  if (!EDITABLE_ROLES.includes(role)) throw new ApiError("Bu rolning ruxsatlari o'zgarmaydi", 422, "ROLE_LOCKED");
}

function assertKnown(list: readonly string[]) {
  const bad = list.find((p) => !isKnownPermission(p));
  if (bad) throw new ApiError(`Noma'lum ruxsat: ${bad}`, 422, "UNKNOWN_PERMISSION");
}

/** Rol uchun to'liq ro'yxat keladi - bazaga faqat koddan farqi yoziladi */
export async function saveRolePermissions(role: Role, desired: string[], actor: SessionUser) {
  assertEditableRole(role);
  assertKnown(desired);
  const diffs = diffOverrides(defaultPermissionsForRole(role), desired);
  await prisma.$transaction([
    prisma.rolePermissionOverride.deleteMany({ where: { role } }),
    prisma.rolePermissionOverride.createMany({ data: diffs.map((d) => ({ ...d, role, updatedById: actor.id })) }),
  ]);
  await log(actor.id, "UPDATE", `${roleLabel[role]} roli ruxsatlari o'zgartirildi (${diffs.length} ta farq)`);
  return { overrides: diffs.length };
}

export async function resetRolePermissions(role: Role, actor: SessionUser) {
  assertEditableRole(role);
  await prisma.rolePermissionOverride.deleteMany({ where: { role } });
  await log(actor.id, "UPDATE", `${roleLabel[role]} roli ruxsatlari standartga qaytarildi`);
}

// ── Xodim istisnolari ──────────────────────────────────────────

async function loadTarget(userId: string, actor: SessionUser) {
  if (userId === actor.id) throw new ApiError("O'z ruxsatlaringizni o'zgartira olmaysiz", 422, "SELF_LOCKOUT");
  const u = await prisma.user.findUnique({ where: { id: userId }, include: { customRole: true } });
  if (!u) throw new ApiError("Foydalanuvchi topilmadi", 404);
  return u;
}

/** Xodimning istisnolarsiz ruxsatlari (maxsus rol yoki rol shabloni) */
async function templateFor(u: { role: Role; customRole: { permissions: unknown } | null }): Promise<string[]> {
  if (u.customRole && Array.isArray(u.customRole.permissions)) return expandPermissions(u.customRole.permissions as string[]);
  const overrides = await prisma.rolePermissionOverride.findMany({ where: { role: canonicalRole(u.role) } });
  return rolePermissions(u.role, overrides);
}

/**
 * Bitta katak: `granted` true/false - istisno, null - rol bo'yicha.
 * Shablon bilan bir xil bo'lsa istisno saqlanmaydi.
 */
export async function setUserOverride(userId: string, permission: string, granted: boolean | null, actor: SessionUser) {
  assertKnown([permission]);
  const u = await loadTarget(userId, actor);
  const template = await templateFor(u);
  if (isFullAccess(template)) throw new ApiError("Bu xodimda barcha ruxsatlar bor - istisno kerak emas", 422, "FULL_ACCESS");
  const same = granted !== null && template.includes(permission) === granted;
  if (granted === null || same) {
    await prisma.userPermissionOverride.deleteMany({ where: { userId, permission } });
  } else {
    await prisma.userPermissionOverride.upsert({
      where: { userId_permission: { userId, permission } },
      create: { userId, permission, granted, updatedById: actor.id },
      update: { granted, updatedById: actor.id },
    });
  }
  await log(
    actor.id,
    "UPDATE",
    `${u.name}: ${permissionLabel(permission)} - ${granted === null || same ? "rol bo'yicha" : granted ? "ruxsat berildi" : "olib qo'yildi"}`
  );
}

export async function resetUserOverrides(userId: string, actor: SessionUser) {
  const u = await loadTarget(userId, actor);
  await prisma.userPermissionOverride.deleteMany({ where: { userId } });
  await log(actor.id, "UPDATE", `${u.name}: shaxsiy istisnolar olib tashlandi`);
}

export async function setUserCustomRole(userId: string, customRoleId: string | null, actor: SessionUser) {
  const u = await loadTarget(userId, actor);
  let label = roleLabel[u.role];
  if (customRoleId) {
    const cr = await prisma.customRole.findUnique({ where: { id: customRoleId } });
    if (!cr) throw new ApiError("Rol topilmadi", 404);
    label = cr.label;
  }
  await prisma.user.update({ where: { id: userId }, data: { customRoleId } });
  await log(actor.id, "UPDATE", `${u.name}: rol - ${label}`);
}

// ── Maxsus rollar ──────────────────────────────────────────────

function slug(label: string) {
  const base = label
    .toLowerCase()
    .replace(/[ʻʼ'`‘’]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 30);
  return base || "rol";
}

async function assertLabelFree(label: string, exceptId?: string) {
  const clash = await prisma.customRole.findFirst({
    where: { label: { equals: label, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) },
  });
  if (clash || Object.values(roleLabel).some((l) => l.toLowerCase() === label.toLowerCase())) {
    throw new ApiError("Bunday nomli rol bor - boshqa nom bering", 409, "ROLE_EXISTS");
  }
}

export async function createCustomRole(
  input: { label: string; copyFromRole?: Role | null; copyFromCustomId?: string | null },
  actor: SessionUser
) {
  const label = input.label.trim();
  if (label.length < 2 || label.length > 40) throw new ApiError("Nom 2-40 belgi bo'lsin", 422);
  await assertLabelFree(label);
  let permissions: string[] = ["dashboard.read", "tasks.read", "tasks.write"];
  if (input.copyFromCustomId) {
    const src = await prisma.customRole.findUnique({ where: { id: input.copyFromCustomId } });
    if (!src) throw new ApiError("Rol topilmadi", 404);
    permissions = expandPermissions((src.permissions as string[]) ?? []);
  } else if (input.copyFromRole) {
    const overrides = await prisma.rolePermissionOverride.findMany({ where: { role: canonicalRole(input.copyFromRole) } });
    const p = rolePermissions(input.copyFromRole, overrides);
    permissions = isFullAccess(p) ? [...ALL_PERMISSIONS] : p;
  }
  permissions = permissions.filter(isKnownPermission);
  let key = slug(label);
  for (let i = 2; await prisma.customRole.findUnique({ where: { key } }); i += 1) key = `${slug(label)}_${i}`;
  const role = await prisma.customRole.create({ data: { key, label, permissions } });
  await log(actor.id, "CREATE", `Yangi rol: ${label}`);
  return role;
}

export async function updateCustomRole(id: string, input: { label?: string; permissions?: string[] }, actor: SessionUser) {
  const cr = await prisma.customRole.findUnique({ where: { id } });
  if (!cr) throw new ApiError("Rol topilmadi", 404);
  const data: { label?: string; permissions?: string[] } = {};
  if (input.label !== undefined) {
    const label = input.label.trim();
    if (label.length < 2 || label.length > 40) throw new ApiError("Nom 2-40 belgi bo'lsin", 422);
    await assertLabelFree(label, id);
    data.label = label;
  }
  if (input.permissions) {
    assertKnown(input.permissions);
    data.permissions = [...new Set(input.permissions)].sort();
  }
  await prisma.customRole.update({ where: { id }, data });
  await log(actor.id, "UPDATE", `Rol o'zgartirildi: ${data.label ?? cr.label}`);
}

export async function deleteCustomRole(id: string, actor: SessionUser) {
  const cr = await prisma.customRole.findUnique({ where: { id }, include: { _count: { select: { users: true } } } });
  if (!cr) throw new ApiError("Rol topilmadi", 404);
  if (cr._count.users > 0) {
    throw new ApiError(`Bu rolga ${cr._count.users} ta xodim biriktirilgan - avval ularni boshqa rolga o'tkazing`, 409, "ROLE_IN_USE");
  }
  await prisma.customRole.delete({ where: { id } });
  await log(actor.id, "DELETE", `Rol o'chirildi: ${cr.label}`);
}

// ── Sahifa ma'lumoti ───────────────────────────────────────────

export async function loadAccessPage() {
  const [labels, roleOverrides, customRoles, users] = await Promise.all([
    getRoleLabels(),
    prisma.rolePermissionOverride.findMany(),
    prisma.customRole.findMany({ orderBy: { label: "asc" }, include: { _count: { select: { users: true } } } }),
    prisma.user.findMany({
      where: { role: { notIn: ["MIJOZ", "TAMINOTCHI", "HAYDOVCHI"] } },
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
      include: { customRole: { select: { id: true, label: true, permissions: true } }, permissionOverrides: true },
    }),
  ]);
  const byRole = (role: Role) => roleOverrides.filter((o) => o.role === role);

  const roles = (["RAHBAR", ...EDITABLE_ROLES] as Role[]).map((role) => ({
    role,
    label: labels[role],
    defaultLabel: roleLabel[role],
    locked: role === "RAHBAR",
    defaults: expandPermissions(defaultPermissionsForRole(role)),
    permissions: rolePermissions(role, byRole(role)),
    userCount: users.filter((u) => canonicalRole(u.role) === role && !u.customRoleId).length,
  }));

  return {
    roles,
    labels,
    customRoles: customRoles.map((c) => ({
      id: c.id,
      label: c.label,
      permissions: expandPermissions((c.permissions as string[]) ?? []),
      userCount: c._count.users,
    })),
    users: users.map((u) => {
      const template = u.customRole
        ? expandPermissions((u.customRole.permissions as string[]) ?? [])
        : rolePermissions(u.role, byRole(canonicalRole(u.role)));
      return {
        id: u.id,
        name: u.name,
        username: u.username,
        role: u.role,
        roleText: u.customRole?.label ?? labels[u.role],
        customRoleId: u.customRoleId,
        isActive: u.isActive,
        template,
        overrides: u.permissionOverrides.map((o) => ({ permission: o.permission, granted: o.granted })),
        effective: applyOverrides(template, u.permissionOverrides),
      };
    }),
  };
}

export type AccessPageData = Awaited<ReturnType<typeof loadAccessPage>>;
