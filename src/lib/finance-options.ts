// Moliya oynalari uchun tanlov ro'yxatlari (hisoblar, kategoriyalar,
// bo'limlar, kontragentlar, xodimlar, kurs) - serverda bir marta yig'iladi.
import { prisma } from "./prisma";
import { latestUsdRate } from "./finance";

export interface FinanceAccountOption {
  id: string;
  name: string;
  type: "CASH" | "BANK";
  currency: string;
  balance: number;
  isActive: boolean;
  groupName: string | null;
}

export interface FinanceCategoryOption {
  id: string;
  name: string;
  type: "income" | "expense";
  color: string | null;
  icon: string | null;
  isSystem: boolean;
  archived: boolean;
  subcategories: { id: string; name: string; archived: boolean }[];
}

export interface FinanceOptions {
  accounts: FinanceAccountOption[];
  categories: FinanceCategoryOption[];
  departments: { id: string; name: string; isActive: boolean; color: string | null }[];
  counterparties: { id: string; name: string; type: string; phone?: string | null }[];
  users: { id: string; name: string }[];
  /** 1 USD necha so'm (oxirgi kurs) */
  usdRate: number | null;
}

export async function loadFinanceOptions(): Promise<FinanceOptions> {
  const [accounts, categories, departments, counterparties, users, usdRate] = await Promise.all([
    prisma.account.findMany({ orderBy: [{ isActive: "desc" }, { sortOrder: "asc" }, { name: "asc" }] }),
    prisma.transactionCategory.findMany({
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: { subcategories: { orderBy: [{ sortOrder: "asc" }, { name: "asc" }] } },
    }),
    prisma.financeDepartment.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    prisma.counterparty.findMany({
      where: { deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true, type: true, phone: true },
      take: 1000,
    }),
    prisma.user.findMany({
      where: { isActive: true, role: { notIn: ["MIJOZ", "TAMINOTCHI", "HAYDOVCHI"] } },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    latestUsdRate("UZS"),
  ]);
  return {
    accounts: accounts.map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      currency: a.currency,
      balance: a.balanceCache,
      isActive: a.isActive,
      groupName: a.groupName,
    })),
    categories: categories.map((c) => ({
      id: c.id,
      name: c.name,
      type: c.type === "income" ? "income" : "expense",
      color: c.color,
      icon: c.icon,
      isSystem: c.isSystem,
      archived: !!c.archivedAt,
      subcategories: c.subcategories.map((s) => ({ id: s.id, name: s.name, archived: !!s.archivedAt })),
    })),
    departments: departments.map((d) => ({ id: d.id, name: d.name, isActive: d.isActive, color: d.color })),
    counterparties,
    users,
    usdRate,
  };
}
