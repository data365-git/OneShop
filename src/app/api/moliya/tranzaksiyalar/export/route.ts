import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { handleError, requireApiPermission } from "@/lib/api";
import { paymentDirLabel, paymentMethodLabel, paymentSourceLabel, paymentStatusLabel } from "@/lib/labels";
import { buildPaymentWhere, paymentInclude, toPaymentRow, type PaymentFilters } from "@/lib/finance";

function csvCell(v: string | number | null | undefined): string {
  return `"${String(v ?? "").replace(/"/g, '""')}"`;
}

async function csvResponse(where: Prisma.PaymentWhereInput) {
  const payments = await prisma.payment.findMany({
    where,
    orderBy: { date: "desc" },
    take: 10000,
    include: paymentInclude,
  });

  const header = [
    "Raqam",
    "Chek",
    "Sana",
    "Vaqt",
    "Tur",
    "Holat",
    "Kategoriya",
    "Subkategoriya",
    "Kontragent",
    "Hisob",
    "Qabul qiluvchi hisob",
    "Summa",
    "Valyuta",
    "Kurs (1 USD)",
    "Dollar ekvivalenti",
    "To'lov usuli",
    "Bo'lim",
    "Loyiha",
    "Mas'ul",
    "Kiritgan",
    "Manba",
    "Izoh",
  ];
  const rows = payments.map(toPaymentRow).map((p) => [
    p.number,
    p.receipt,
    p.dateOnly,
    p.time,
    paymentDirLabel[p.dir],
    paymentStatusLabel[p.status],
    p.categoryName,
    p.subcategoryName,
    p.counterpartyName,
    p.accountName,
    p.targetAccountName,
    String(p.dir === "OUT" ? -p.amount : p.amount),
    p.currency,
    p.exchangeRate,
    p.usdAmount,
    paymentMethodLabel[p.paymentMethod],
    p.department,
    p.project,
    p.responsibleName,
    p.createdByName,
    paymentSourceLabel[p.sourceType as keyof typeof paymentSourceLabel] ?? p.sourceType,
    p.description,
  ]);

  // BOM - Excel UTF-8 ni o'zi tanisin (o'zbekcha harflar buzilmasin)
  const csv = "﻿" + [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\n");

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="tranzaksiyalar-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}

// CSV eksport: sahifadagi filtrlar bilan bir xil ro'yxat (korzinadagilarsiz)
export async function GET(req: Request) {
  try {
    await requireApiPermission("finance.read");
    await requireApiPermission("export.run");
    const url = new URL(req.url);
    const f: PaymentFilters = Object.fromEntries(url.searchParams.entries());
    const trash = url.searchParams.get("trash") === "1";
    return await csvResponse(buildPaymentWhere(f, { trash }));
  } catch (e) {
    return handleError(e);
  }
}

const Body = z.object({ ids: z.array(z.string().min(1).max(64)).min(1, "Hech narsa tanlanmagan").max(10000) });

// Faqat jadvalda tanlangan tranzaksiyalar
export async function POST(req: Request) {
  try {
    await requireApiPermission("finance.read");
    await requireApiPermission("export.run");
    const { ids } = Body.parse(await req.json());
    return await csvResponse({ id: { in: ids } });
  } catch (e) {
    return handleError(e);
  }
}
