import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/page-header";
import { formatMoney, formatDateTime } from "@/lib/utils";
import {
  orderTypeLabel,
  paymentTxLabel,
  orderStatusLabel,
  orderChannelLabel,
  paymentTypeLabel,
} from "@/lib/labels";
import Link from "next/link";
import { FileText, FlaskConical, Phone, User } from "lucide-react";
import { cn, formatPhone } from "@/lib/utils";
import StageStepper from "./stage-stepper";
import LogisticsPanel from "./logistics-panel";
import LinkedTasks from "@/components/tasks/linked-tasks";
import { getSession, hasPermission } from "@/lib/auth";
import { tashkentToday } from "@/lib/finance-core";
import { computeRecipeRequirements } from "@/lib/production";
import { formatNumber } from "@/lib/utils";
import { unitTypeLabel } from "@/lib/labels";

export const dynamic = "force-dynamic";

export default async function OrderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ variant?: string; tab?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const variant = sp.variant === "2" ? 2 : sp.variant === "3" ? 3 : 1;
  const session = await getSession();
  const [order, driverEmployees] = await Promise.all([
    prisma.order.findUnique({
      where: { id },
      include: {
        client: true,
        seller: true,
        assignedEmployee: true,
        items: { include: { catalogProduct: true } },
        additionalItems: true,
        payments: { orderBy: { date: "desc" } },
        statusHistory: { orderBy: { changedAt: "desc" } },
      },
    }),
    prisma.employee.findMany({
      where: { position: "Haydovchi" },
      include: { counterparty: { select: { name: true, phone: true } } },
      orderBy: { counterparty: { name: "asc" } },
    }),
  ]);
  if (!order) notFound();

  const drivers = driverEmployees.map((e) => ({
    id: e.counterpartyId,
    name: e.counterparty.name,
    phone: e.counterparty.phone,
    carNumber: e.carNumber,
  }));

  const debt = (order.agreedAmount ?? 0) - order.paidAmount;
  const itemsSubtotal = order.items.reduce(
    (s, it) => s + it.quantity * it.unitPrice,
    0
  );
  const additionalTotal = order.additionalItems.reduce(
    (s, a) => s + a.totalPrice,
    0
  );
  // Buyurtma yaratishdagi hisoblash tartibi bilan bir xil
  // (src/app/api/orders/route.ts): subtotal -> chegirma -> QQS -> jami.
  const discountAmount =
    order.discountPercent > 0
      ? (itemsSubtotal * order.discountPercent) / 100
      : order.discountAmount;
  const afterDiscount = itemsSubtotal - discountAmount;
  const taxAmount = (afterDiscount * order.taxRate) / 100;

  // Retsept (BOM) bo'yicha xomashyo holati - faqat ishlab chiqarish
  // buyurtmalari uchun.  Advisory ko'rsatuv, hech narsani o'zgartirmaydi
  // (Acham'ning "max producible" hisoblash naqshiga o'xshash).
  const materialReqs =
    order.type === "MANUFACTURING"
      ? await prisma.$transaction((tx) => computeRecipeRequirements(tx, order.id))
      : [];

  const cur = order.orderCurrency;
  const clientName = order.client?.name ?? order.clientNameSnapshot ?? "-";
  const clientPhone = order.client?.phone ?? order.clientPhoneSnapshot ?? null;
  const canTasks = !!session && hasPermission(session, "tasks.read");
  const base = `/buyurtmalar/${order.id}`;

  // ---- Bloklar (uchala variantda ham bir xil, faqat joylashuvi farq qiladi) ----

  const info: [string, React.ReactNode][] = [
    ["Turi", orderTypeLabel[order.type]],
    ["Kanal", order.channel ? orderChannelLabel[order.channel] : "-"],
    ["To'lov usuli", order.paymentType ? paymentTypeLabel[order.paymentType] : "-"],
    ["Sotuvchi", order.seller?.name ?? "-"],
    ["Menejer", order.assignedEmployee?.name ?? "-"],
    ["Yaratilgan", formatDateTime(order.createdAt)],
  ];

  const clientBlock = (
    <div className="flex items-center gap-3 min-w-0">
      <span className="w-10 h-10 shrink-0 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
        <User size={18} />
      </span>
      <div className="min-w-0">
        <p className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">Mijoz</p>
        {order.clientId ? (
          <Link href={`/mijozlar/${order.clientId}`} className="block font-bold text-ink hover:text-primary truncate">
            {clientName}
          </Link>
        ) : (
          <p className="font-bold text-ink truncate">{clientName}</p>
        )}
        {clientPhone && (
          <a href={`tel:${clientPhone}`} className="inline-flex items-center gap-1 text-xs text-ink-soft hover:text-primary tabular-nums">
            <Phone size={11} /> {formatPhone(clientPhone)}
          </a>
        )}
      </div>
    </div>
  );

  const money = (label: string, value: number, tone?: "success" | "danger") => (
    <div className="min-w-0">
      <p className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">{label}</p>
      <p className={cn("text-lg font-extrabold tabular-nums leading-tight mt-0.5", tone === "success" ? "text-success" : tone === "danger" ? "text-danger" : "text-ink")}>
        {formatMoney(value, cur)}
      </p>
    </div>
  );

  // Mijoz + asosiy summalar - sahifaning eng muhim qatori
  const summary = (
    <div className="panel p-4 md:p-5 mb-4 grid grid-cols-2 md:grid-cols-4 gap-4 items-center">
      <div className="col-span-2 md:col-span-1">{clientBlock}</div>
      {money("Jami", order.agreedAmount ?? 0)}
      {money("To'langan", order.paidAmount, "success")}
      {money("Qoldiq", debt, debt > 0 ? "danger" : "success")}
    </div>
  );

  const infoCard = (
    <section className="panel">
      <h3 className="px-5 py-3 border-b border-border font-bold text-[15px]">Ma&apos;lumot</h3>
      <dl className="px-5 py-3 text-[13px] divide-y divide-border">
        {info.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 py-2">
            <dt className="text-ink-soft">{k}</dt>
            <dd className="font-semibold text-right">{v}</dd>
          </div>
        ))}
        {order.note && (
          <div className="py-2">
            <dt className="text-ink-soft mb-0.5">Izoh</dt>
            <dd className="whitespace-pre-wrap">{order.note}</dd>
          </div>
        )}
      </dl>
    </section>
  );

  // Ma'lumot - gorizontal (3-variant uchun)
  const infoGrid = (
    <dl className="grid grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-3 text-[13px]">
      {info.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">{k}</dt>
          <dd className="font-semibold truncate">{v}</dd>
        </div>
      ))}
    </dl>
  );

  const totalRow = (label: React.ReactNode, value: React.ReactNode, cls?: string) => (
    <div className={cn("flex justify-between gap-3 py-1.5", cls)}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );

  // Mahsulotlar + qo'shimcha xarajatlar + jami - bitta kartada
  const productsCard = (
    <section className="panel overflow-hidden">
      <h3 className="px-5 py-3 border-b border-border font-bold text-[15px] flex items-center justify-between">
        Mahsulotlar <span className="chip bg-slate-100 text-slate-700">{order.items.length} ta</span>
      </h3>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
              <th className="text-left px-5 py-2.5">Nomi</th>
              <th className="text-right px-3 py-2.5">Miqdor</th>
              <th className="text-right px-3 py-2.5 hidden sm:table-cell">Narx</th>
              <th className="text-right px-5 py-2.5">Summa</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {order.items.map((it) => (
              <tr key={it.id}>
                <td className="px-5 py-2.5 font-semibold min-w-[140px]">{it.productNameSnapshot}</td>
                <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                  {it.quantity} {unitTypeLabel[it.unitType as keyof typeof unitTypeLabel] ?? it.unitType.toLowerCase()}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap text-ink-soft hidden sm:table-cell">{formatMoney(it.unitPrice, it.currency)}</td>
                <td className="px-5 py-2.5 text-right tabular-nums whitespace-nowrap font-semibold">
                  {formatMoney(it.quantity * it.unitPrice, it.currency)}
                </td>
              </tr>
            ))}
            {order.additionalItems.map((a) => (
              <tr key={a.id} className="bg-panel-2/60">
                <td className="px-5 py-2.5" colSpan={2}>
                  <span className="chip bg-slate-100 text-slate-700 mr-2">Qo&apos;shimcha</span>
                  {a.name}
                  {a.note && <span className="text-ink-soft"> - {a.note}</span>}
                </td>
                <td className="hidden sm:table-cell" />
                <td className="px-5 py-2.5 text-right tabular-nums whitespace-nowrap font-semibold">{formatMoney(a.totalPrice, a.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="px-5 py-3 border-t border-border text-[13px] text-ink-soft md:w-[min(360px,100%)] md:ml-auto">
        {totalRow("Mahsulotlar", formatMoney(itemsSubtotal, cur))}
        {discountAmount > 0 &&
          totalRow(
            `Chegirma${order.discountPercent > 0 ? ` (${order.discountPercent}%)` : ""}`,
            <span className="text-success">-{formatMoney(discountAmount, cur)}</span>
          )}
        {order.taxRate > 0 && totalRow(`QQS ${order.taxRate}%`, formatMoney(taxAmount, cur))}
        {additionalTotal > 0 && totalRow("Qo'shimcha xarajatlar", formatMoney(additionalTotal, cur))}
        {totalRow("Jami", formatMoney(order.agreedAmount ?? 0, cur), "pt-2 mt-1 border-t border-border text-ink font-extrabold text-[15px]")}
        {order.exchangeRateSnapshot && (
          <p className="text-[11px] text-right mt-1">
            Kurs: 1 {cur} = {order.exchangeRateSnapshot} UZS
          </p>
        )}
      </div>
    </section>
  );

  const materialsCard = materialReqs.length > 0 && (
    <section className="panel overflow-hidden">
      <h3 className="px-5 py-3 border-b border-border font-bold text-[15px] flex items-center gap-2">
        <FlaskConical size={16} className="text-primary" /> Xomashyo holati (retsept bo&apos;yicha)
      </h3>
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
            <th className="text-left px-5 py-2.5">Xomashyo</th>
            <th className="text-right px-3 py-2.5">Kerak</th>
            <th className="text-right px-3 py-2.5">Omborda</th>
            <th className="text-right px-5 py-2.5">Holat</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {materialReqs.map((r) => (
            <tr key={r.materialProductId}>
              <td className="px-5 py-2.5 font-semibold">{r.materialName}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">
                {formatNumber(r.requiredQty)} {unitTypeLabel[r.unit as keyof typeof unitTypeLabel] ?? r.unit}
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums text-ink-soft">{formatNumber(r.availableQty)}</td>
              <td className="px-5 py-2.5 text-right">
                {r.shortage > 0 ? (
                  <span className="chip bg-rose-50 text-rose-700">-{formatNumber(r.shortage)} yetmaydi</span>
                ) : (
                  <span className="chip bg-emerald-50 text-emerald-700">Yetarli</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="px-5 py-2.5 text-xs text-ink-soft border-t border-border">
        {order.status === "READY" || order.status === "DELIVERED"
          ? "Bu buyurtma uchun xomashyo allaqachon ombordan ayirilgan."
          : "Xomashyo «Tayyor» bosqichiga o'tganda ombordan avtomatik ayiriladi."}
      </p>
    </section>
  );

  const paymentsCard = (
    <section className="panel overflow-hidden">
      <h3 className="px-5 py-3 border-b border-border font-bold text-[15px] flex items-center justify-between">
        To&apos;lovlar
        <span className="text-[13px] font-semibold text-ink-soft tabular-nums">
          {order.payments.length > 0 && `${order.payments.length} ta`}
        </span>
      </h3>
      {order.payments.length === 0 ? (
        <p className="px-5 py-4 text-[13px] text-ink-soft">To&apos;lov hali yo&apos;q</p>
      ) : (
        <ul className="divide-y divide-border">
          {order.payments.map((p) => (
            <li key={p.id} className="px-5 py-2.5 flex items-center justify-between gap-3 text-[13px]">
              <div className="min-w-0">
                <p className="font-semibold">{paymentTxLabel[p.type]}</p>
                <p className="text-xs text-ink-soft tabular-nums">{formatDateTime(p.date)}</p>
              </div>
              <p className={cn("font-bold tabular-nums whitespace-nowrap", p.type.endsWith("_OUT") ? "text-danger" : "text-success")}>
                {p.type.endsWith("_OUT") ? "-" : "+"}
                {formatMoney(p.amount, p.currency)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  const logistics = (
    <LogisticsPanel
      orderId={order.id}
      drivers={drivers}
      initial={{
        driverName: order.driverName ?? "",
        driverPhone: order.driverPhone ?? "",
        driverCarNumber: order.driverCarNumber ?? "",
        deliveryCost: order.deliveryCost ?? 0,
        deliveryAddress: order.deliveryAddress ?? "",
        receiverName: order.receiverName ?? "",
        receiverPhone: order.receiverPhone ?? "",
        expectedDeliveryDate: order.expectedDeliveryDate ? order.expectedDeliveryDate.toISOString().slice(0, 10) : "",
        deliveryPaid: !!order.deliveryPaidAt,
      }}
    />
  );

  const tasks = canTasks && session && (
    <LinkedTasks
      order={{ id: order.id, orderNumber: order.orderNumber }}
      department="sales"
      today={tashkentToday()}
      canWrite={hasPermission(session, "tasks.write")}
      me={session.id}
    />
  );

  const historyCard = (
    <section className="panel">
      <h3 className="px-5 py-3 border-b border-border font-bold text-[15px]">Holat tarixi</h3>
      {order.statusHistory.length === 0 ? (
        <p className="px-5 py-4 text-[13px] text-ink-soft">Tarix yo&apos;q</p>
      ) : (
        <ol className="px-5 py-3 space-y-3 text-[13px]">
          {order.statusHistory.map((h, i) => (
            <li key={h.id} className="flex items-start gap-3">
              <span className={cn("w-2 h-2 rounded-full mt-1.5 shrink-0", i === 0 ? "bg-primary" : "bg-slate-300")} />
              <div className="flex-1 min-w-0 flex items-center justify-between gap-2">
                <span className={cn("font-semibold", i > 0 && "text-ink-soft")}>{orderStatusLabel[h.toStatus]}</span>
                <span className="text-xs text-ink-soft tabular-nums whitespace-nowrap">{formatDateTime(h.changedAt)}</span>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );

  const nakladnoy = (
    <a
      href={`/api/orders/${order.id}/nakladnoy`}
      target="_blank"
      rel="noopener noreferrer"
      className="btn-soft h-8 px-3 text-xs"
      title="Nakladnoy chiqarish (PDF)"
    >
      <FileText size={14} /> Nakladnoy
    </a>
  );

  // Vaqtincha: uch xil joylashuvni solishtirish uchun almashtirgich
  const variantSwitch = (
    <div className="flex items-center gap-1 rounded-xl border border-border bg-panel p-1" title="Joylashuv varianti">
      {[1, 2, 3].map((v) => (
        <Link
          key={v}
          href={v === 1 ? base : `${base}?variant=${v}`}
          className={cn(
            "px-2.5 py-1 rounded-lg text-xs font-bold",
            variant === v ? "bg-[#0f172a] text-white dark:bg-slate-800 dark:text-[#0f172a]" : "text-ink-soft hover:bg-slate-100"
          )}
        >
          Variant {v}
        </Link>
      ))}
    </div>
  );

  const header = (
    <>
      <PageHeader title={`Buyurtma ${order.orderNumber}`} subtitle={formatDateTime(order.createdAt)} back="/buyurtmalar" actions={variantSwitch} />
      <StageStepper orderId={order.id} currentStatus={order.status} type={order.type} actions={nakladnoy} />
    </>
  );

  // 1-variant: chapda ish qismi (mahsulotlar, to'lovlar), o'ngda ma'lumot ustuni
  if (variant === 1) {
    return (
      <div>
        {header}
        {summary}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          <div className="lg:col-span-2 space-y-4 min-w-0">
            {productsCard}
            {materialsCard}
            {paymentsCard}
            {tasks}
          </div>
          <div className="space-y-4 min-w-0">
            {infoCard}
            {logistics}
            {historyCard}
          </div>
        </div>
      </div>
    );
  }

  // 2-variant: xulosa qatori + tablar (bir vaqtda bitta bo'lim)
  if (variant === 2) {
    const tabs = [
      { key: "umumiy", label: "Mahsulotlar" },
      { key: "tolov", label: `To'lovlar (${order.payments.length})` },
      { key: "yetkazish", label: "Yetkazish" },
      ...(canTasks ? [{ key: "vazifa", label: "Vazifalar" }] : []),
      { key: "tarix", label: "Tarix" },
    ];
    const tab = tabs.some((t) => t.key === sp.tab) ? sp.tab! : "umumiy";
    return (
      <div>
        {header}
        {summary}
        <div className="flex items-center gap-1 mb-4 overflow-x-auto">
          {tabs.map((t) => (
            <Link
              key={t.key}
              href={`${base}?variant=2${t.key === "umumiy" ? "" : `&tab=${t.key}`}`}
              scroll={false}
              className={cn(
                "px-3 py-1.5 rounded-lg text-[13px] font-semibold whitespace-nowrap transition-colors",
                tab === t.key ? "bg-[#0f172a] text-white dark:bg-slate-800 dark:text-[#0f172a]" : "text-slate-600 hover:text-ink hover:bg-slate-100"
              )}
            >
              {t.label}
            </Link>
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
          <div className="lg:col-span-2 space-y-4 min-w-0">
            {tab === "umumiy" && (
              <>
                {productsCard}
                {materialsCard}
              </>
            )}
            {tab === "tolov" && paymentsCard}
            {tab === "yetkazish" && logistics}
            {tab === "vazifa" && tasks}
            {tab === "tarix" && historyCard}
          </div>
          <div className="min-w-0">{infoCard}</div>
        </div>
      </div>
    );
  }

  // 3-variant: hujjat ko'rinishi - bitta ustun, yuqorida mijoz va ma'lumot
  return (
    <div className="max-w-5xl mx-auto">
      {header}
      <section className="panel p-5 mb-4 space-y-4">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 items-center pb-4 border-b border-border">
          <div className="col-span-2 md:col-span-1">{clientBlock}</div>
          {money("Jami", order.agreedAmount ?? 0)}
          {money("To'langan", order.paidAmount, "success")}
          {money("Qoldiq", debt, debt > 0 ? "danger" : "success")}
        </div>
        {infoGrid}
      </section>
      <div className="space-y-4">
        {productsCard}
        {materialsCard}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          {paymentsCard}
          {logistics}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          {tasks || <div className="hidden md:block" />}
          {historyCard}
        </div>
      </div>
    </div>
  );
}
