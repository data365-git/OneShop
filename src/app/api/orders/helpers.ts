import type { Currency, Prisma } from "@prisma/client";
import { ApiError } from "@/lib/api";
import { clientDebt, debtInUzs } from "@/lib/debts";
import { latestUsdRate } from "@/lib/finance";

type Tx = Prisma.TransactionClient;

/** Sotuvchi (SOTUVCHI/SELLER roli) faqat o'zi sotgan buyurtmalarni ko'radi */
export function isSellerRole(role: string | undefined | null): boolean {
  return role === "SOTUVCHI" || role === "SELLER";
}

/** Sessiya foydalanuvchisi sotuvchi bo'lsa - buyurtmalarga qo'llanadigan where */
export function sellerScope(session: { id: string; role?: string | null } | null): Prisma.OrderWhereInput {
  if (!session || !isSellerRole(session.role)) return {};
  return { seller: { is: { employee: { is: { userId: session.id } } } } };
}

/** Foydalanuvchining xodim yozuvi (sotuvchi sifatida buyurtmaga yoziladi) */
export async function sellerOf(tx: Tx, userId: string): Promise<string | undefined> {
  const e = await tx.employee.findUnique({ where: { userId }, select: { counterpartyId: true } });
  return e?.counterpartyId;
}

/**
 * Kredit limit: mijozning hozirgi qarzi (valyuta bo'yicha, lib/debts) + yangi
 * summa so'mga o'girilib limit bilan solishtiriladi. Biznes xatosi 422 bilan
 * qaytadi.
 */
export async function assertCreditLimit(
  tx: Tx,
  clientId: string,
  addAmount: number,
  currency: Currency
) {
  if (addAmount <= 0) return;
  const profile = await tx.clientProfile.findUnique({ where: { counterpartyId: clientId } });
  if (!profile?.creditLimitEnabled || profile.creditLimit == null) return;

  const rate = await latestUsdRate("UZS");
  const debt = await clientDebt(tx, clientId);
  const cur = debtInUzs(debt.byCurrency, rate);
  const add = debtInUzs({ [currency]: addAmount }, rate);
  if (Object.keys(cur.unconverted).length > 0 || Object.keys(add.unconverted).length > 0) {
    throw new ApiError(
      "Kredit limitni tekshirib bo'lmadi: valyuta kursi belgilanmagan. Sozlamalarda kursni kiriting.",
      422,
      "NO_RATE"
    );
  }
  const limitUzs =
    profile.creditLimitCurrency === "UZS"
      ? profile.creditLimit
      : profile.creditLimitCurrency === "USD" && rate
        ? profile.creditLimit * rate
        : null;
  if (limitUzs == null) return;
  const projected = cur.uzs + add.uzs;
  if (projected > limitUzs + 0.01) {
    const f = (n: number) => Math.round(n).toLocaleString("ru-RU");
    throw new ApiError(
      `Kredit limit oshib ketdi: joriy qarz ${f(cur.uzs)} + yangi ${f(add.uzs)} = ${f(projected)} so'm. Ruxsat: ${f(limitUzs)} so'm`,
      422,
      "CREDIT_LIMIT"
    );
  }
}

/**
 * Takroriy yuborishdan himoya (idempotency): mijoz yuborgan kalit
 * `Order.idempotencyKey` (unikal) ustuniga yoziladi. Bir xil kalit bilan
 * ikkinchi so'rov yangi buyurtma yaratmaydi - server mavjudini qaytaradi.
 * Buyurtma raqami odatdagi qisqa ko'rinishda qoladi.
 */
export async function findOrderByIdemKey<T extends Prisma.OrderFindFirstArgs>(
  db: { order: { findFirst: (args: T) => Promise<unknown> } },
  prefix: string,
  key: string,
  args?: Omit<T, "where">
) {
  return db.order.findFirst({
    ...(args ?? {}),
    where: { idempotencyKey: key, orderNumber: { startsWith: `${prefix}-` } },
  } as T);
}

export function isUniqueViolation(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { code?: string }).code === "P2002";
}
