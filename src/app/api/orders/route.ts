import { assertStockAvailable } from "@/lib/stock-guard";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { assertMinPrices } from "@/lib/product-prices";
import { ApiError, handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { generateOrderNumber } from "@/lib/utils";
import { notifyGroup, escape } from "@/lib/telegram";
import { assertClientVisible } from "@/lib/client-scope";
import { computeTotals } from "./calc";
import {
  assertCreditLimit,
  findOrderByIdemKey,
  isUniqueViolation,
  sellerOf,
  sellerScope,
} from "./helpers";

const CreateOrder = z.object({
  /** Ixtiyoriy: mijoz yaratgan kalit - qayta yuborilsa ikkinchi buyurtma yaratilmaydi */
  idempotencyKey: z.string().regex(/^[A-Za-z0-9]{12,64}$/).optional(),
  clientId: z.string().min(1),
  type: z.enum(["RETAIL", "WHOLESALE", "MANUFACTURING", "POS"]),
  priority: z
    .enum(["NORMAL", "HIGH", "VIP", "URGENT_1D", "URGENT_3D", "URGENT_7D"])
    .default("NORMAL"),
  orderCurrency: z.enum(["UZS", "USD", "EUR", "RUB"]),
  exchangeRate: z.number().positive().nullable().optional(),
  taxRate: z.number().min(0).max(100).default(0),
  taxAmount: z.number().min(0).default(0),
  discountPercent: z.number().min(0).max(100).default(0),
  discountAmount: z.number().min(0).default(0),
  // To'lov usuli — To'liq to'lov/Zaklad hozirning o'zida pul qabul qilingan
  // hisobga (kassa/bank) tushadi; Qarz bo'lsa hech narsa olinmaydi, butun
  // summa qarz sifatida qoladi (agreedAmount - paidAmount orqali hisoblanadi).
  paymentType: z.enum(["FULL", "PARTIAL", "DEFERRED"]).default("DEFERRED"),
  depositAmount: z.number().min(0).optional(),
  paymentAccountId: z.string().optional(),
  // Sotuvchi (xodim kontragent id). Berilmasa - buyurtmani yaratgan xodim.
  sellerEmployeeId: z.string().optional(),
  note: z.string().optional(),
  // Yetkazish (logistika) — endi buyurtma yaratilayotgan paytdayoq
  // kiritilishi mumkin, keyin alohida qo'shish shart emas.
  driverName: z.string().optional(),
  driverPhone: z.string().optional(),
  driverCarNumber: z.string().optional(),
  deliveryAddress: z.string().optional(),
  deliveryCost: z.number().min(0).optional(),
  receiverName: z.string().optional(),
  receiverPhone: z.string().optional(),
  expectedDeliveryDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  // Qo'shimcha xarajatlar (Bojxona, Logistika, Montaj...) - narxga
  // qo'shilmaydi va Moliyaga AVTOMATIK yozilmaydi (ma'lumot uchun). Pulni
  // Moliyaga buyurtma sahifasidagi "Xarajatni Moliyaga yozish" tugmasi bilan
  // kiritiladi.
  additionalItems: z
    .array(z.object({ name: z.string().min(1), amount: z.number().min(0) }))
    .optional(),
  items: z
    .array(
      z.object({
        catalogProductId: z.string().min(1),
        productName: z.string().min(1),
        quantity: z.number().positive(),
        unitPrice: z.number().min(0),
        recipeId: z.string().optional(),
      })
    )
    .min(1),
});

export async function GET(req: Request) {
  try {
    const session = await requireApiPermission("orders.read");
    const { searchParams } = new URL(req.url);
    const clientId = searchParams.get("clientId") ?? undefined;
    const openOnly = searchParams.get("open") === "1";

    const orders = await prisma.order.findMany({
      where: {
        ...sellerScope(session),
        ...(clientId ? { clientId } : {}),
        ...(openOnly ? { status: { not: "CANCELLED" } } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: clientId ? 50 : 100,
      include: { client: { select: { name: true } } },
    });

    const filtered = openOnly
      ? orders.filter((o) => (o.agreedAmount ?? 0) - o.paidAmount > 0.01)
      : orders;

    return jsonOk({ orders: filtered });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("orders.write");
    const body = CreateOrder.parse(await req.json());

    const prefix = body.type === "MANUFACTURING" ? "MF" : body.type === "POS" ? "PS" : "BZ";
    if (body.idempotencyKey) {
      const existing = await findOrderByIdemKey(prisma, prefix, body.idempotencyKey);
      if (existing) return jsonOk({ order: existing, duplicate: true });
    }

    const { discount, taxRateStored, total } = computeTotals({
      items: body.items,
      discountPercent: body.discountPercent,
      discountAmount: body.discountAmount,
      taxRate: body.taxRate,
      taxAmount: body.taxAmount,
    });

    const paidNow =
      body.paymentType === "FULL"
        ? total
        : body.paymentType === "PARTIAL"
          ? Math.min(body.depositAmount ?? 0, total)
          : 0;
    if (body.paymentType !== "DEFERRED" && !body.paymentAccountId) {
      return jsonErr("To'lov qabul qilinadigan hisobni tanlang", 422);
    }
    if (body.paymentType === "PARTIAL" && paidNow <= 0) {
      return jsonErr("Avans summasini kiriting", 422);
    }

    // Snapshot the exchange rate for non-UZS orders.
    // If the client supplied one, trust that; otherwise fall back to settings.
    let exchangeRate: number | null = null;
    if (body.orderCurrency !== "UZS") {
      if (body.exchangeRate) {
        exchangeRate = body.exchangeRate;
      } else {
        const setting = await prisma.setting.findUnique({
          where: { key: "exchange_rate_usd" },
        });
        exchangeRate = Number(
          ((setting?.value as { rate?: number } | null)?.rate) ??
            process.env.DEFAULT_EXCHANGE_RATE ??
            12200
        );
      }
    }

    // Minimal narxdan past narx faqat rahbar (catalog.price_edit) ruxsati bilan
    await assertMinPrices(prisma, session, body.items, body.orderCurrency, exchangeRate ?? 0);

    // Chakana/ulgurji pipeline endi "Buyurtma olindi"dan boshlanadi —
    // so'rov/maslahat/narx bosqichlari CRM-lead darajasida hisoblanadi,
    // tizimga kiritilgan buyurtma allaqachon qabul qilingan hisoblanadi.
    // POS o'zining eski 2-bosqichli oqimini saqlab qoladi.
    const initialStatus =
      body.type === "MANUFACTURING"
        ? "NEW"
        : body.type === "POS"
          ? "YANGI_SOROV"
          : "BUYURTMA_OLINDI";

    let order;
    try {
      order = await createOrder();
    } catch (err) {
      // Bir vaqtda kelgan ikkinchi so'rov: raqam band - birinchisi yaratilgan
      if (body.idempotencyKey && isUniqueViolation(err)) {
        const existing = await findOrderByIdemKey(prisma, prefix, body.idempotencyKey);
        if (existing) return jsonOk({ order: existing, duplicate: true });
      }
      throw err;
    }

    async function createOrder() {
    return prisma.$transaction(async (tx) => {
      let paymentAccount = null as Awaited<ReturnType<typeof tx.account.findUnique>>;
      if (paidNow > 0) {
        paymentAccount = await tx.account.findUnique({
          where: { id: body.paymentAccountId },
        });
        if (!paymentAccount || !paymentAccount.isActive) {
          throw new ApiError("Hisob topilmadi yoki faol emas", 422);
        }
        if (paymentAccount.currency !== body.orderCurrency) {
          throw new ApiError(
            `Hisob valyutasi mos emas (${paymentAccount.currency} - buyurtma ${body.orderCurrency}da)`,
            422
          );
        }
      }

      const client = await tx.counterparty.findFirst({
        where: { id: body.clientId, deletedAt: null },
      });
      if (!client) throw new ApiError("Mijoz topilmadi", 422, "CLIENT_NOT_FOUND");
      await assertClientVisible(session, client.id);

      const productIds = [...new Set(body.items.map((it) => it.catalogProductId))];
      const products = await tx.catalogProduct.findMany({
        where: { id: { in: productIds } },
        select: { id: true, unitType: true },
      });
      // Buyurtma qatori mahsulotning o'z birligida yoziladi (kg, m2...) -
      // avval hamma qator "dona" bo'lib qolardi
      const unitOf = new Map(products.map((p) => [p.id, p.unitType]));
      if (products.length !== productIds.length) {
        throw new ApiError("Mahsulotlardan biri katalogda topilmadi (o'chirilgan bo'lishi mumkin)", 422);
      }

      // Sotuv omborda bor miqdordan ko'p bo'lolmaydi (ishlab chiqarish bundan mustasno)
      if (body.type !== "MANUFACTURING") {
        await assertStockAvailable(
          tx,
          body.items.map((it) => ({ catalogProductId: it.catalogProductId, qty: it.quantity, name: it.productName }))
        );
      }

      // Kredit limit: qarz valyuta bo'yicha hisoblanadi (lib/debts), so'mga o'giriladi
      await assertCreditLimit(tx, client.id, Math.max(0, total - paidNow), body.orderCurrency);

      const sellerId = body.sellerEmployeeId ?? (await sellerOf(tx, session.id));
      const created = await tx.order.create({
        data: {
          orderNumber: generateOrderNumber(prefix),
          idempotencyKey: body.idempotencyKey ?? null,
          type: body.type,
          status: initialStatus,
          priority: body.priority,
          orderCurrency: body.orderCurrency,
          exchangeRateSnapshot: exchangeRate,
          taxRate: taxRateStored,
          discountPercent: body.discountPercent,
          discountAmount: discount,
          clientId: client.id,
          clientNameSnapshot: client.name,
          clientPhoneSnapshot: client.phone,
          sellerEmployeeId: sellerId,
          agreedAmount: total,
          estimatedAmount: total,
          paidAmount: paidNow,
          paymentType: body.paymentType,
          note: body.note,
          driverName: body.driverName,
          driverPhone: body.driverPhone,
          driverCarNumber: body.driverCarNumber,
          deliveryAddress: body.deliveryAddress,
          deliveryCost: body.deliveryCost,
          receiverName: body.receiverName,
          receiverPhone: body.receiverPhone,
          expectedDeliveryDate: body.expectedDeliveryDate
            ? new Date(body.expectedDeliveryDate)
            : undefined,
          items: {
            create: body.items.map((it) => ({
              catalogProductId: it.catalogProductId,
              productNameSnapshot: it.productName,
              quantity: it.quantity,
              unitType: unitOf.get(it.catalogProductId),
              unitPrice: it.unitPrice,
              currency: body.orderCurrency,
              recipeId: it.recipeId,
            })),
          },
          additionalItems: {
            create: (body.additionalItems ?? []).map((it) => ({
              name: it.name,
              quantity: 1,
              unitPrice: it.amount,
              totalPrice: it.amount,
              currency: body.orderCurrency,
            })),
          },
          statusHistory: {
            create: {
              toStatus: initialStatus,
              changedById: session.id,
              reason: "Buyurtma yaratildi",
            },
          },
        },
      });
      if (paidNow > 0 && paymentAccount) {
        await tx.payment.create({
          data: {
            type: paymentAccount.type === "CASH" ? "CASH_IN" : "BANK_IN",
            accountId: paymentAccount.id,
            amount: paidNow,
            currency: body.orderCurrency,
            sourceType: "ORDER",
            sourceId: created.id,
            sourceLabel: created.orderNumber,
            orderId: created.id,
            counterpartyId: client.id,
            counterpartyNameSnapshot: client.name,
            description:
              body.paymentType === "FULL"
                ? `To'liq to'lov - ${created.orderNumber}`
                : `Zaklad (boshlang'ich to'lov) - ${created.orderNumber}`,
            createdById: session.id,
          },
        });
        await tx.account.update({
          where: { id: paymentAccount.id },
          data: { balanceCache: { increment: paidNow } },
        });
      }

      await tx.log.create({
        data: {
          userId: session.id,
          screen: "/buyurtmalar",
          action: "CREATE",
          description: `Buyurtma yaratildi: ${created.orderNumber}`,
        },
      });
      return created;
    });
    }

    if (order.priority === "VIP") {
      notifyGroup(
        `👑 <b>VIP buyurtma!</b>\n` +
          `📦 ${escape(order.orderNumber)}\n` +
          `👤 ${escape(order.clientNameSnapshot ?? "-")} - ${escape(order.clientPhoneSnapshot ?? "-")}\n` +
          `💰 ${(order.agreedAmount ?? 0).toLocaleString("ru-RU")} ${order.orderCurrency}`
      );
    }

    return jsonOk({ order });
  } catch (e) {
    return handleError(e);
  }
}
