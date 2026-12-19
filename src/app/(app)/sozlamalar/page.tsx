import { CRM_ENABLED } from "@/lib/features";
import { parsePageSize } from "@/lib/page-size";
import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/page-header";
import { getSession, hasPermission } from "@/lib/auth";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { Prisma, Role } from "@prisma/client";
import { getRoleLabels } from "@/lib/permissions";
import ListToolbar from "@/components/list-toolbar";
import Pagination from "@/components/pagination";
import { Users, Landmark, Layers, Building2, ArrowRightLeft, ShieldCheck, ShieldAlert, Send, KeyRound, LogOut, ChevronRight } from "lucide-react";
import UsersManager from "./users-manager";
import SettingsTabs from "./settings-tabs";
import CategoriesManager from "./categories-manager";
import CrmStagesManager from "./crm-stages-manager";
import OrderStagesManager from "./order-stages-manager";
import WarehousesManager from "./warehouses-manager";
import ExchangeRateManager from "./exchange-rate-manager";
import TelegramSetup from "./telegram-setup";
import { isTelegramConfigured } from "@/lib/telegram";
import MyTelegramCard from "@/components/security/my-telegram-card";
import VoiceStatusCard from "@/components/telegram/voice-status-card";
import DailyReportSettings from "@/components/telegram/daily-report-settings";
import { canManageSecurity } from "@/lib/security/route-helpers";

export const dynamic = "force-dynamic";

const FILTER_ROLES: Role[] = ["RAHBAR", "SOTUVCHI", "SEX_MUDIRI", "OMBORCHI", "BUXGALTER", "TAMINOTCHI", "MIJOZ", "HAYDOVCHI", "USER"];

const USER_SORTS = [
  { key: "new", label: "Yangi qo'shilgan avval" },
  { key: "old", label: "Eski qo'shilgan avval" },
  { key: "name_asc", label: "Ismi (A-Z)" },
  { key: "name_desc", label: "Ismi (Z-A)" },
  { key: "login", label: "Login (A-Z)" },
  { key: "last_login", label: "Oxirgi kirish (yangisi avval)" },
];

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ uq?: string; urole?: string; ustatus?: string; sort?: string; size?: string; page?: string }>;
}) {
  const sp = await searchParams;
  const session = await getSession();
  if (!session) redirect("/login");
  const roleLabel = await getRoleLabels();
  const canSettings = hasPermission(session, "settings.read");
  // Faqat ko'rish ruxsati bo'lsa - yozish tugmalari ko'rsatilmaydi (server baribir rad etadi)
  const canWrite = hasPermission(session, "settings.write");
  const canEmployees = hasPermission(session, "employees.read");

  // Mening profilim - hammaga: parol va chiqish shu yerda
  const profile = (
    <div className="panel p-5 mb-4">
      <div className="flex flex-wrap items-center gap-4">
        <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-700 grid place-items-center font-extrabold text-lg">
          {session.name
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 2)
            .map((w) => w[0]!.toUpperCase())
            .join("")}
        </div>
        <div className="flex-1 min-w-[160px]">
          <p className="text-[15px] font-bold">{session.name}</p>
          <p className="text-[13px] text-ink-soft">@{session.username}</p>
          <p className="mt-1.5 flex items-center gap-1.5 text-xs text-ink-soft">
            <span className="chip bg-slate-100 text-slate-700">
              <ShieldCheck size={12} /> {roleLabel[session.role].replace(" (eski)", "")}
            </span>
            {session.permissions.length === 1 && session.permissions[0] === "*"
              ? "barcha ruxsatlar"
              : `${session.permissions.length} ta ruxsat`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/parolni-almashtirish" className="btn-soft">
            <KeyRound size={15} /> Parolni almashtirish
          </Link>
          <form action="/api/auth/logout" method="POST">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-xl border border-rose-200 bg-panel text-rose-600 text-[13px] font-bold hover:bg-rose-50 transition-colors"
            >
              <LogOut size={15} /> Chiqish
            </button>
          </form>
        </div>
      </div>
    </div>
  );

  if (!canSettings) {
    return (
      <div>
        <PageHeader title="Sozlamalar" subtitle="Profilingiz" />
        {profile}
        <MyTelegramCard />
        <VoiceStatusCard />
      </div>
    );
  }

  // Foydalanuvchilar ro'yxati: qidiruv, rol/holat filtri, saralash, sahifalash
  const uq = (sp.uq ?? "").trim();
  const userWhere: Prisma.UserWhereInput = {
    ...(uq
      ? {
          OR: [
            { name: { contains: uq, mode: "insensitive" } },
            { username: { contains: uq, mode: "insensitive" } },
          ],
        }
      : {}),
    ...(sp.urole ? { role: sp.urole as Role } : {}),
    ...(sp.ustatus === "active" ? { isActive: true } : sp.ustatus === "blocked" ? { isActive: false } : {}),
  };
  const userSort = USER_SORTS.some((x) => x.key === sp.sort) ? sp.sort! : "new";
  const userOrder: Prisma.UserOrderByWithRelationInput[] =
    userSort === "old"
      ? [{ createdAt: "asc" }]
      : userSort === "name_asc"
        ? [{ name: "asc" }]
        : userSort === "name_desc"
          ? [{ name: "desc" }]
          : userSort === "login"
            ? [{ username: "asc" }]
            : userSort === "last_login"
              ? [{ lastLoginAt: { sort: "desc", nulls: "last" } }]
              : [{ createdAt: "desc" }];
  const userSize = parsePageSize(sp.size, [20, 50, 100], 20);
  const userPage = Math.max(1, Number(sp.page) || 1);

  const [users, userCount, userTotal, warehouses, accounts, categories, rateSetting, rateHistory] = await Promise.all([
    prisma.user.findMany({
      where: userWhere,
      orderBy: userOrder,
      include: { customRole: true },
      skip: (userPage - 1) * userSize,
      take: userSize,
    }),
    prisma.user.count({ where: userWhere }),
    prisma.user.count(),
    prisma.warehouse.findMany({ orderBy: { name: "asc" } }),
    prisma.account.findMany({ orderBy: [{ isActive: "desc" }, { name: "asc" }] }),
    prisma.productCategory.findMany({ orderBy: { sortOrder: "asc" }, include: { _count: { select: { products: true } } } }),
    prisma.setting.findUnique({ where: { key: "exchange_rate_usd" } }),
    prisma.fxRate.findMany({ where: { base: "USD", quote: "UZS" }, orderBy: { effectiveAt: "desc" }, take: 5 }),
  ]);
  const currentRate = (rateSetting?.value as { rate?: number } | null)?.rate ?? 12200;
  // Foydalanuvchi -> xodim kartochkasi
  const employees = users.length
    ? await prisma.employee.findMany({ where: { userId: { in: users.map((u) => u.id) } }, select: { userId: true, counterpartyId: true } })
    : [];
  const employeeOf = new Map(employees.map((e) => [e.userId, e.counterpartyId]));
  const userTotalPages = Math.max(1, Math.ceil(userCount / userSize));
  const userBuildHref = (p: number) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, page: p > 1 ? String(p) : undefined })) if (v) params.set(k, v);
    const qs = params.toString();
    return qs ? `/sozlamalar?${qs}` : "/sozlamalar";
  };

  return (
    <div>
      <PageHeader title="Sozlamalar" subtitle="Tizim va hisoblar boshqaruvi" />

      {profile}

      <SettingsTabs
        tabs={[
          {
            id: "foydalanuvchilar",
            label: "Foydalanuvchilar",
            anchors: [],
            content: (
              <>
        {/* Xavfsizlik: ikki bosqichli kirish, qurilmalar, jurnal - faqat rahbar */}
        {canManageSecurity(session) && (
          <Link href="/sozlamalar/xavfsizlik" className="panel p-5 flex items-center gap-3" data-link="xavfsizlik">
            <span className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
              <ShieldAlert size={16} />
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-[15px] font-bold">Xavfsizlik</span>
              <span className="block text-[13px] text-ink-soft">Ikki bosqichli kirish (Telegram), qurilmalar va kirishlar jurnali</span>
            </span>
            <ChevronRight size={18} className="text-ink-soft" />
          </Link>
        )}

        {/* Foydalanuvchilar */}
        <section id="foydalanuvchilar" className="panel p-5 scroll-mt-20">
          <UsersManager
            header={(
            <>
              <span className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
                <Users size={16} />
              </span>
              <h2 className="text-[15px] font-bold">Foydalanuvchilar</h2>
              <span className="chip bg-slate-100 text-slate-700">{userTotal}</span>
            </>
          )}
            extra={
              <Link href="/sozlamalar/ruxsatlar" className="btn-soft h-8 px-3 text-xs">
                <ShieldCheck size={14} /> Ruxsatlar
              </Link>
            }
            canWrite={canWrite}
            filtersActive={!!(uq || sp.urole || sp.ustatus)}
            toolbar={
              <ListToolbar
                searchKey="uq"
                searchPlaceholder="Ism yoki login bo'yicha qidirish…"
                selects={[
                  { key: "urole", label: "Rol", options: FILTER_ROLES.map((value) => ({ value, label: roleLabel[value] })) },
                  {
                    key: "ustatus",
                    label: "Holat",
                    options: [
                      { value: "active", label: "Faol" },
                      { value: "blocked", label: "Bloklangan" },
                    ],
                  },
                ]}
                settings={{ pageKey: "users", title: "Foydalanuvchilar", sorts: USER_SORTS, defaultSort: "new", sizes: [20, 50, 100], defaultSize: 20, noColumns: true }}
              />
            }
            pagination={<Pagination page={Math.min(userPage, userTotalPages)} totalPages={userTotalPages} totalCount={userCount} pageSize={userSize} buildHref={userBuildHref} />}
            users={users.map((u) => ({
              employeeId: canEmployees ? (employeeOf.get(u.id) ?? null) : null,
              id: u.id,
              username: u.username,
              name: u.name,
              role: u.role,
              customRoleLabel: u.customRole?.label ?? null,
              isActive: u.isActive,
              mustChangePassword: u.mustChangePassword,
              lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
            }))}
            meId={session.id}
            roleLabel={roleLabel}
          />
        </section>

        {/* Hisoblar - Moliya bo'limida boshqariladi (takror jadval o'rniga havola) */}
        <Link href="/moliya/hisoblar" className="panel p-5 flex items-center gap-3 hover:border-blue-300">
          <span className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
            <Landmark size={16} />
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-[15px] font-bold">Hisoblar (kassa va bank)</span>
            <span className="block text-[13px] text-ink-soft">{accounts.length} ta hisob - Moliya → Hisoblar bo&apos;limida boshqariladi</span>
          </span>
          <ChevronRight size={18} className="text-ink-soft" />
        </Link>

              </>
            ),
          },
          {
            id: "ombor",
            label: "Ombor va kategoriya",
            anchors: ["omborlar", "kategoriyalar"],
            content: (
              <>
        {/* Omborlar */}
        <section id="omborlar" className="panel p-5 scroll-mt-20">
          <WarehousesManager
            header={(
            <>
              <span className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
                <Building2 size={16} />
              </span>
              <h2 className="text-[15px] font-bold">Omborlar</h2>
              <span className="chip bg-slate-100 text-slate-700">{warehouses.length}</span>
            </>
          )}
            canWrite={canWrite}
            warehouses={warehouses.map((w) => ({
              id: w.id,
              name: w.name,
              address: w.address,
              isActive: w.isActive,
            }))}
          />
        </section>

        {/* Kategoriyalar */}
        <section id="kategoriyalar" className="panel p-5 scroll-mt-20">
          <CategoriesManager
            header={(
            <>
              <span className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
                <Layers size={16} />
              </span>
              <h2 className="text-[15px] font-bold">Mahsulot kategoriyalari</h2>
              <span className="chip bg-slate-100 text-slate-700">{categories.length}</span>
            </>
          )}
            canWrite={canWrite}
            categories={categories.map((c) => ({
              id: c.id,
              name: c.name,
              sortOrder: c.sortOrder,
              parentId: c.parentId,
              productCount: c._count.products,
            }))}
          />
        </section>

              </>
            ),
          },
          {
            id: "buyurtma-bosqichlari",
            label: "Buyurtma bosqichlari",
            anchors: [],
            content: (
              <section id="buyurtma-bosqichlari" className="panel p-5 scroll-mt-20">
                <OrderStagesManager canWrite={canWrite} />
              </section>
            ),
          },
          ...(CRM_ENABLED
            ? [
                {
                  id: "crm",
                  label: "CRM bosqichlari",
                  anchors: [],
                  content: (
                    <section id="crm" className="panel p-5 scroll-mt-20">
                      <CrmStagesManager canWrite={canWrite} />
                    </section>
                  ),
                },
              ]
            : []),
          {
            id: "kurs",
            label: "Valyuta kursi",
            anchors: [],
            content: (

        <section id="kurs" className="panel p-5 scroll-mt-20">
          <header className="flex items-center gap-2 mb-4">
            <span className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
              <ArrowRightLeft size={16} />
            </span>
            <h2 className="text-[15px] font-bold">Valyuta kursi</h2>
          </header>
          <ExchangeRateManager
            current={currentRate}
            canWrite={canWrite}
            history={rateHistory.map((r) => ({ id: r.id, rate: r.rate, at: r.effectiveAt.toISOString() }))}
          />
        </section>
            ),
          },
          {
            id: "telegram",
            label: "Telegram",
            anchors: [],
            content: (
              <>
        <MyTelegramCard />
        <VoiceStatusCard showLeaders />
        {/* Telegram bot */}
        <section id="telegram-bot" className="panel p-5 scroll-mt-20">
          <header className="flex items-center gap-2 mb-4">
            <span className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
              <Send size={16} />
            </span>
            <h2 className="text-[15px] font-bold">Telegram bot</h2>
          </header>
          <TelegramSetup configured={isTelegramConfigured()} canWrite={canWrite} />
        </section>
        <DailyReportSettings canWrite={canWrite} />
              </>
            ),
          },
        ]}
      />
    </div>
  );
}
