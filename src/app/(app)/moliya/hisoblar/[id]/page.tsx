import { parsePageSize } from "@/lib/page-size";
import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import AnimatedNumber from "@/components/animated-number";
import PageHeader from "@/components/page-header";
import EmptyState from "@/components/empty-state";
import Pagination from "@/components/pagination";
import ClickableRow from "@/components/clickable-row";
import { PageTableStyle } from "@/components/page-settings";
import { getSession, hasPermission } from "@/lib/auth";
import { cn, formatMoney } from "@/lib/utils";
import { accountTypeLabel, paymentSourceLabel } from "@/lib/labels";
import { ArrowLeftRight, CreditCard, TrendingUp, TrendingDown, Wallet } from "lucide-react";
import { Prisma } from "@prisma/client";
import { round2, tashkentDayStart, tashkentToday } from "@/lib/finance-core";
import { buildPaymentWhere, paymentInclude, toPaymentRow, type PaymentFilters } from "@/lib/finance";
import { loadFinanceOptions } from "@/lib/finance-options";
import { CounterpartyLink, DirBadge, EntityLink, StatusBadge } from "@/components/finance/ui";
import { signedMoney } from "@/components/finance/account-cards";
import FinanceFilters from "@/components/finance/filters";
import AccountActions from "@/components/finance/account-actions";

export const dynamic = "force-dynamic";

const SIZES = [25, 50, 100];

type SP = PaymentFilters & { page?: string; sort?: string; size?: string };

// Hisob ko'chirmasi: har operatsiyadan keyingi qoldiq hozirgi balansdan orqaga
// qarab hisoblanadi - shuning uchun u doim hisob kartasidagi balansga to'g'ri
// keladi. Qidiruv, filtr va tartib faqat ko'rinadigan qatorlarni tanlaydi;
// qoldiq har doim hisobning to'liq tarixidan olinadi.
export default async function AccountLedgerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SP>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const session = await getSession();
  const canWrite = hasPermission(session, "finance.write");
  const canManage = hasPermission(session, "finance.manage");
  const pageNum = Math.max(1, Number(sp.page) || 1);
  const PAGE_SIZE = parsePageSize(sp.size, SIZES, 50);
  const account = await prisma.account.findUnique({ where: { id } });
  if (!account) notFound();

  // Hisob har doim shu sahifaniki (URL dagi `account` e'tiborga olinmaydi)
  const where = buildPaymentWhere({ ...sp, account: id });
  const involve = { OR: [{ accountId: id }, { targetAccountId: id }], deletedAt: null };

  // Hisob ko'chirmasi uchun har operatsiyaning hisobga ta'siri (paymentEffects
  // bilan bir xil qoida): tasdiqlangan, o'chirilmagan, bekor qilinmagan operatsiya
  // kirimda +summa, chiqimda va ko'chirishda (jo'natuvchi) -summa, qabul qiluvchi
  // hisobda +targetAmount (yo'q bo'lsa summa). Boshqa holatda 0.
  const deltaSql = Prisma.sql`(
    CASE WHEN p."status" = 'CONFIRMED' AND p."voidedAt" IS NULL THEN
      (CASE WHEN p."accountId" = ${id} THEN (CASE WHEN p."type" IN ('CASH_IN', 'BANK_IN') THEN p."amount" ELSE -p."amount" END) ELSE 0 END)
      + (CASE WHEN p."type" = 'TRANSFER' AND p."targetAccountId" = ${id} THEN COALESCE(p."targetAmount", p."amount") ELSE 0 END)
    ELSE 0 END
  )`;
  const monthStart = tashkentDayStart(`${tashkentToday().slice(0, 7)}-01`);

  const orderBy =
    sp.sort === "old"
      ? [{ date: "asc" as const }, { seq: "asc" as const }]
      : sp.sort === "sum_desc"
        ? [{ amount: "desc" as const }, { date: "desc" as const }]
        : sp.sort === "sum_asc"
          ? [{ amount: "asc" as const }, { date: "desc" as const }]
          : [{ date: "desc" as const }, { seq: "desc" as const }];

  // Hisobning butun tarixi sahifaga yuklanmaydi: yig'indilar bazada hisoblanadi,
  // qoldiq esa faqat ko'rinayotgan qatorlar uchun (oyna yig'indisi bilan).
  const [agg, options, filteredCount, totalCount, pageRows] = await Promise.all([
    prisma.$queryRaw<
      { total: number | null; income: number | null; expense: number | null; tin: number | null; tout: number | null; min: number | null; mout: number | null }[]
    >(Prisma.sql`
      WITH e AS (
        SELECT p."date" AS d, (p."type" = 'TRANSFER') AS tr, ${deltaSql} AS delta
        FROM "Payment" p
        WHERE (p."accountId" = ${id} OR p."targetAccountId" = ${id}) AND p."deletedAt" IS NULL
      )
      SELECT
        COALESCE(SUM(delta), 0)::float8 AS total,
        COALESCE(SUM(delta) FILTER (WHERE NOT tr AND delta > 0), 0)::float8 AS income,
        COALESCE(-SUM(delta) FILTER (WHERE NOT tr AND delta <= 0), 0)::float8 AS expense,
        COALESCE(SUM(delta) FILTER (WHERE tr AND delta > 0), 0)::float8 AS tin,
        COALESCE(-SUM(delta) FILTER (WHERE tr AND delta <= 0), 0)::float8 AS tout,
        COALESCE(SUM(delta) FILTER (WHERE NOT tr AND delta > 0 AND d >= ${monthStart}), 0)::float8 AS min,
        COALESCE(-SUM(delta) FILTER (WHERE NOT tr AND delta <= 0 AND d >= ${monthStart}), 0)::float8 AS mout
      FROM e
    `),
    loadFinanceOptions(),
    prisma.payment.count({ where }),
    prisma.payment.count({ where: involve }),
    prisma.payment.findMany({
      where,
      orderBy,
      skip: (pageNum - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: paymentInclude,
    }),
  ]);

  const a = agg[0];
  const income = round2(a?.income ?? 0);
  const expense = round2(a?.expense ?? 0);
  const transferIn = round2(a?.tin ?? 0);
  const transferOut = round2(a?.tout ?? 0);
  const monthIn = round2(a?.min ?? 0);
  const monthOut = round2(a?.mout ?? 0);
  const opening = round2(account.balanceCache - (a?.total ?? 0));
  const openingMismatch = Math.abs(opening - account.openingBalance) > 0.009;

  // Ko'rinayotgan qatorlar uchun: har qatordan keyingi qoldiq = hozirgi balans
  // minus shu qatordan yangi (sana, raqam bo'yicha) operatsiyalar ta'siri.
  const balanceAfter = new Map<string, number>();
  const deltaOf = new Map<string, number>();
  if (pageRows.length > 0) {
    const ids = pageRows.map((r) => r.id);
    const win = await prisma.$queryRaw<{ id: string; delta: number; newer: number }[]>(Prisma.sql`
      SELECT t."id", t."delta"::float8 AS delta, (t."cum" - t."delta")::float8 AS newer
      FROM (
        SELECT p."id", ${deltaSql} AS delta,
               SUM(${deltaSql}) OVER (ORDER BY p."date" DESC, p."seq" DESC) AS cum
        FROM "Payment" p
        WHERE (p."accountId" = ${id} OR p."targetAccountId" = ${id}) AND p."deletedAt" IS NULL
      ) t
      WHERE t."id" IN (${Prisma.join(ids)})
    `);
    for (const w of win) {
      deltaOf.set(w.id, round2(w.delta));
      balanceAfter.set(w.id, round2(account.balanceCache - w.newer));
    }
  }
  const rows = pageRows.map(toPaymentRow);
  const totalPages = Math.max(1, Math.ceil(filteredCount / PAGE_SIZE));
  const hasFilters = Object.entries(sp).some(([k, v]) => typeof v === "string" && v && !["page", "sort", "size", "account"].includes(k));

  const cards = [
    {
      label: "Boshlang'ich qoldiq",
      value: account.openingBalance,
      icon: <Wallet size={16} />,
      tone: account.openingBalance < 0 ? "text-danger" : "text-ink",
      sub: openingMismatch ? `Tarixdan hisoblangani: ${signedMoney(opening, account.currency)}` : undefined,
    },
    { label: "Kirim", value: income, icon: <TrendingUp size={16} />, tone: "text-success", sub: `Bu oy: ${signedMoney(monthIn, account.currency, true)}` },
    { label: "Chiqim", value: expense, icon: <TrendingDown size={16} />, tone: "text-danger", sub: `Bu oy: ${signedMoney(-monthOut, account.currency)}` },
    {
      label: "Ko'chirishlar",
      value: transferIn - transferOut,
      icon: <ArrowLeftRight size={16} />,
      tone: "text-ink",
      sub: `Kirgan ${formatMoney(transferIn, account.currency)} · chiqqan ${formatMoney(transferOut, account.currency)}`,
    },
  ];

  const hrefFor = (p: number) => {
    const params = new URLSearchParams(
      Object.entries(sp).filter(([k, v]) => typeof v === "string" && v && k !== "page") as [string, string][]
    );
    params.set("page", String(p));
    return `/moliya/hisoblar/${id}?${params.toString()}`;
  };

  return (
    <div>
      <PageHeader
        back="/moliya/hisoblar"
        title={account.name}
        subtitle={`${accountTypeLabel[account.type]} · ${account.currency}${account.accountNumber ? ` · ${account.accountNumber}` : ""}${account.isActive ? "" : " · arxivda"}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn("chip text-[13px] py-1.5 px-3", account.balanceCache < 0 ? "bg-rose-50 text-rose-700" : "bg-blue-50 text-blue-700")}>
              Balans: {signedMoney(account.balanceCache, account.currency)}
            </span>
            <Link href={`/moliya/tranzaksiyalar?account=${account.id}`} className="btn-soft">
              Tranzaksiyalarda ochish
            </Link>
          </div>
        }
      />

      <div className="mb-4">
        <AccountActions
          options={options}
          accountId={account.id}
          accountName={account.name}
          currency={account.currency}
          balance={account.balanceCache}
          isActive={account.isActive}
          canWrite={canWrite}
          canManage={canManage}
          canAdjust={hasPermission(session, "finance.adjust")}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-4">
        {cards.map((c) => (
          <div key={c.label} className="panel p-5">
            <div className="flex items-center gap-2.5 mb-3">
              <div className="w-8 h-8 rounded-xl grid place-items-center bg-blue-50 text-blue-600">{c.icon}</div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">{c.label}</span>
            </div>
            <p className={cn("text-2xl font-extrabold tabular-nums", c.tone)}>
              <AnimatedNumber value={c.value} kind="money" currency={account.currency} rounded />
            </p>
            {c.sub && <p className="text-xs text-ink-soft mt-1">{c.sub}</p>}
          </div>
        ))}
      </div>

      <div className="mb-4">
        <FinanceFilters
          options={options}
          hideAccount
          settings={{
            pageKey: "hisob-kochirma",
            title: `${account.name} - ko'chirma`,
            sorts: [
              { key: "new", label: "Avval yangilari" },
              { key: "old", label: "Avval eskilari" },
              { key: "sum_desc", label: "Summa: kattadan kichikka" },
              { key: "sum_asc", label: "Summa: kichikdan kattaga" },
            ],
            defaultSort: "new",
            sizes: SIZES,
            defaultSize: 50,
          }}
        />
      </div>

      <div className="panel overflow-hidden">
        <PageTableStyle pageKey="hisob-kochirma" />
        <div className="px-5 py-3 border-b border-border flex items-center justify-between">
          <h3 className="font-bold text-[15px]">Ko&apos;chirma</h3>
          <span className="text-xs text-ink-soft">
            {hasFilters ? `${filteredCount} ta (jami ${totalCount} ta)` : `${totalCount} ta operatsiya`}
          </span>
        </div>
        {rows.length === 0 ? (
          hasFilters ? (
            <EmptyState
              title="Filtr bo'yicha hech narsa topilmadi"
              icon={<CreditCard size={22} />}
              action={
                <Link href={`/moliya/hisoblar/${id}`} className="btn-soft">
                  Filtrni tozalash
                </Link>
              }
            />
          ) : (
            <EmptyState
              title="Operatsiyalar yo'q"
              message={canWrite && account.isActive ? "Yuqoridagi Kirim yoki Chiqim tugmasi bilan birinchi operatsiyani yozing" : "Bu hisobda hozircha kirim yoki chiqim qilinmagan"}
              icon={<CreditCard size={22} />}
            />
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]" data-page-table="hisob-kochirma">
              <thead>
                <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                  <th className="text-left px-3 py-3">Raqam</th>
                  <th className="text-left px-3 py-3">Sana</th>
                  <th className="text-left px-3 py-3">Tur</th>
                  <th className="text-left px-3 py-3">Kim / nima</th>
                  <th className="text-left px-3 py-3">Manba</th>
                  <th className="text-left px-3 py-3">Holat</th>
                  <th className="text-right px-3 py-3">Summa</th>
                  <th className="text-right px-3 py-3">Qoldiq</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const d = deltaOf.get(p.id) ?? 0;
                  const after = balanceAfter.get(p.id) ?? 0;
                  const isTransferIn = p.dir === "TRANSFER" && p.targetAccountId === id;
                  const otherId = isTransferIn ? p.accountId : p.targetAccountId;
                  const otherName = isTransferIn ? p.accountName : p.targetAccountName;
                  return (
                    <ClickableRow
                      key={p.id}
                      href={`/moliya/tranzaksiyalar?q=${p.number}&open=${p.id}`}
                      className={cn("border-b border-border last:border-0 hover:bg-panel-2", (p.voided || p.status !== "CONFIRMED") && "opacity-50")}
                    >
                      <td className="px-3 py-2.5 text-xs font-semibold text-ink-soft whitespace-nowrap">
                        <Link href={`/moliya/tranzaksiyalar?q=${p.number}&open=${p.id}`} className="hover:text-primary">
                          {p.number}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 text-ink-soft whitespace-nowrap">
                        {p.dateOnly.split("-").reverse().join(".")}
                        <span className="block text-[11px]">{p.time}</span>
                      </td>
                      <td className="px-3 py-2.5">
                        <DirBadge dir={p.dir} />
                      </td>
                      <td className="px-3 py-2.5 max-w-[260px]">
                        <p className="font-medium truncate">
                          {p.dir === "TRANSFER" ? (
                            <>
                              {isTransferIn ? "Kimdan: " : "Kimga: "}
                              {otherId ? <EntityLink href={`/moliya/hisoblar/${otherId}`}>{otherName}</EntityLink> : otherName}
                            </>
                          ) : p.counterpartyName ? (
                            <CounterpartyLink id={p.counterpartyId} type={p.counterpartyType} name={p.counterpartyName} />
                          ) : (
                            (p.categoryName ?? p.description ?? "Operatsiya")
                          )}
                        </p>
                        {p.description && (p.counterpartyName || p.categoryName || p.dir === "TRANSFER") && <p className="text-xs text-ink-soft truncate">{p.description}</p>}
                      </td>
                      <td className="px-3 py-2.5 text-ink-soft whitespace-nowrap">
                        {p.orderId ? (
                          <Link href={`/buyurtmalar/${p.orderId}`} className="text-primary font-semibold whitespace-nowrap">
                            {p.orderNumber}
                          </Link>
                        ) : (
                          paymentSourceLabel[p.sourceType as keyof typeof paymentSourceLabel]
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusBadge status={p.status} />
                      </td>
                      <td className={cn("px-3 py-2.5 text-right font-bold whitespace-nowrap tabular-nums", d > 0 ? "text-success" : d < 0 ? "text-danger" : "text-ink-soft")}>
                        {d > 0 ? "+" : d < 0 ? "-" : ""}
                        {formatMoney(Math.abs(d) || (isTransferIn ? (p.targetAmount ?? p.amount) : p.amount), account.currency)}
                      </td>
                      <td className={cn("px-3 py-2.5 text-right font-semibold tabular-nums whitespace-nowrap", after < 0 && "text-danger")}>
                        {signedMoney(after, account.currency)}
                      </td>
                    </ClickableRow>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={pageNum} totalPages={totalPages} totalCount={filteredCount} pageSize={PAGE_SIZE} buildHref={hrefFor} />
      </div>
    </div>
  );
}
