import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/page-header";
import { getSession, hasPermission } from "@/lib/auth";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getRoleLabels } from "@/lib/permissions";
import { formatMoney } from "@/lib/utils";
import { Users, Landmark, Layers, Building2, ArrowRightLeft, ShieldCheck, ShieldAlert, Send, KeyRound, LogOut, ChevronRight } from "lucide-react";
import UsersManager from "./users-manager";
import CategoriesManager from "./categories-manager";
import WarehousesManager from "./warehouses-manager";
import ExchangeRateManager from "./exchange-rate-manager";
import TelegramSetup from "./telegram-setup";
import { isTelegramConfigured } from "@/lib/telegram";
import MyTelegramCard from "@/components/security/my-telegram-card";
import { canManageSecurity } from "@/lib/security/route-helpers";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const roleLabel = await getRoleLabels();
  const canSettings = hasPermission(session, "settings.read");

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
      </div>
    );
  }

  const [users, warehouses, accounts, categories, rateSetting] = await Promise.all([
    prisma.user.findMany({
      orderBy: { createdAt: "desc" },
      include: { customRole: true },
    }),
    prisma.warehouse.findMany({ orderBy: { name: "asc" } }),
    prisma.account.findMany({ orderBy: [{ isActive: "desc" }, { name: "asc" }] }),
    prisma.productCategory.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.setting.findUnique({ where: { key: "exchange_rate_usd" } }),
  ]);
  const currentRate = (rateSetting?.value as { rate?: number } | null)?.rate ?? 12200;

  return (
    <div>
      <PageHeader title="Sozlamalar" subtitle="Tizim va hisoblar boshqaruvi" />

      {profile}
      <MyTelegramCard />

      <div className="grid grid-cols-1 gap-4">
        {/* Xavfsizlik: ikki bosqichli kirish, qurilmalar, jurnal - faqat rahbar */}
        {canManageSecurity(session) && (
          <Link href="/sozlamalar/xavfsizlik" className="panel p-5 flex items-center gap-3" data-link="xavfsizlik">
            <span className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
              <ShieldAlert size={16} />
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-[15px] font-bold">Xavfsizlik</span>
              <span className="block text-[13px] text-ink-soft">Ikki bosqichli kirish (@mardonbek_2fa_bot), qurilmalar va kirishlar jurnali</span>
            </span>
            <ChevronRight size={18} className="text-ink-soft" />
          </Link>
        )}

        {/* Foydalanuvchilar */}
        <section className="panel p-5">
          <UsersManager
            header={(
            <>
              <span className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
                <Users size={16} />
              </span>
              <h2 className="text-[15px] font-bold">Foydalanuvchilar</h2>
              <span className="chip bg-slate-100 text-slate-700">{users.length}</span>
            </>
          )}
            extra={
              <Link href="/sozlamalar/ruxsatlar" className="btn-soft h-8 px-3 text-xs">
                <ShieldCheck size={14} /> Ruxsatlar
              </Link>
            }
            users={users.map((u) => ({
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

        {/* Omborlar */}
        <section className="panel p-5">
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
            warehouses={warehouses.map((w) => ({
              id: w.id,
              name: w.name,
              address: w.address,
              isActive: w.isActive,
            }))}
          />
        </section>

        {/* Kategoriyalar */}
        <section className="panel p-5">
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
            categories={categories.map((c) => ({
              id: c.id,
              name: c.name,
              sortOrder: c.sortOrder,
            }))}
          />
        </section>

        {/* Valyuta kursi */}
        <section className="panel p-5">
          <header className="flex items-center gap-2 mb-4">
            <span className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
              <ArrowRightLeft size={16} />
            </span>
            <h2 className="text-[15px] font-bold">Valyuta kursi</h2>
          </header>
          <ExchangeRateManager current={currentRate} />
          <p className="text-xs text-ink-soft mt-2">
            Yangi buyurtmada dollar tanlansa, shu kurs buyurtmaga yozib qo'yiladi.
            Joriy: <b>1 USD = {formatMoney(currentRate, "UZS")}</b>
          </p>
        </section>

        {/* Telegram bot */}
        <section className="panel p-5">
          <header className="flex items-center gap-2 mb-4">
            <span className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
              <Send size={16} />
            </span>
            <h2 className="text-[15px] font-bold">Telegram bot</h2>
          </header>
          <TelegramSetup configured={isTelegramConfigured()} webhookInfo={null} />
        </section>
      </div>
    </div>
  );
}
