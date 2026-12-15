// Botga yozgan odam kim: kontragent (mijoz, ta'minotchi, haydovchi) yoki begona.
// Haydovchi ikki xil saqlanadi: ERPda "Haydovchi" lavozimli XODIM (asosiy) va eski yozuvlarda OTHER turi.
import type { Counterparty, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { BotRole } from "./menus";

export interface BotMeta {
  telegram_id?: number;
  telegram_username?: string | null;
  /** Qaysi raqam bilan ulangan (oxirgi 9 raqam): o'sha raqam kartadan olinsa, kirish ham yopiladi */
  telegram_phone?: string | null;
  awaiting_order_request?: boolean;
  /** "Menejerga yuboraymi?" javobini kutayotgan matnlar: savol xabarining id'si -> matn */
  pending_requests?: Record<string, string>;
  order_draft?: unknown;
  /** Vidjet: "yes" - ilovasi ko'rsatishi isbotlangan; ISO sana - sinov kartasi yuborilgan vaqt */
  widgets?: string | null;
}
export type Party = Counterparty & { employee?: { position: string | null } | null };
export interface Person {
  party: Party;
  role: BotRole;
}

/** Oxirgi 9 raqam: "+998 90 123 45 67", "901234567", "998901234567" - bir xil */
export function phoneKey(phone: string | null | undefined): string {
  const d = (phone ?? "").replace(/\D/g, "");
  return d.length >= 9 ? d.slice(-9) : "";
}
export const metaOf = (c: { metadata: unknown }): BotMeta => (c.metadata as BotMeta | null) ?? {};

/**
 * metadata ichidagi faqat ko'rsatilgan kalitlarni yangilaydi (bazaning o'zida qo'shiladi) -
 * qolgan ma'lumot o'chib ketmaydi va parallel yozuvlar bir-birini bosmaydi.
 */
export async function patchMeta(id: string, patch: Partial<BotMeta>) {
  await prisma.$executeRaw`
    UPDATE "Counterparty"
    SET metadata = (CASE WHEN jsonb_typeof(metadata) = 'object' THEN metadata ELSE '{}'::jsonb END) || ${JSON.stringify(patch)}::jsonb
    WHERE id = ${id}`;
}

export function roleOf(c: Party): BotRole | null {
  if (c.type === "CLIENT") return "CLIENT";
  if (c.type === "SUPPLIER") return "SUPPLIER";
  if (c.type === "OTHER") return "DRIVER";
  // Ishdan bo'shatilgan haydovchi mijozlarning manzil va telefonini ko'rmaydi
  if (c.type === "EMPLOYEE" && c.status !== "active") return null;
  if (c.type === "EMPLOYEE" && /haydovchi/i.test(`${c.employee?.position ?? ""} ${c.name}`)) return "DRIVER";
  return null;
}

const withEmployee = { employee: { select: { position: true } } } satisfies Prisma.CounterpartyInclude;

export async function findPerson(tgId: number): Promise<Person | null> {
  const rows = await prisma.counterparty.findMany({
    where: { deletedAt: null, metadata: { path: ["telegram_id"], equals: tgId } },
    include: withEmployee,
    orderBy: { updatedAt: "desc" },
    take: 5,
  });
  for (const party of rows) {
    const role = roleOf(party);
    if (role) return { party, role };
  }
  return null;
}

/** Telefon bo'yicha faol kontragentlar (format farqi ahamiyatsiz) */
export async function findByPhone(phone: string): Promise<Party[]> {
  const k = phoneKey(phone);
  if (!k) return [];
  const ids = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Counterparty"
    WHERE "deletedAt" IS NULL
      AND (right(regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g'), 9) = ${k}
        OR right(regexp_replace(coalesce(phone2, ''), '[^0-9]', '', 'g'), 9) = ${k})
    LIMIT 10`;
  if (ids.length === 0) return [];
  return prisma.counterparty.findMany({
    where: { id: { in: ids.map((r) => r.id) } },
    include: withEmployee,
    orderBy: { updatedAt: "desc" },
  });
}

/** Bitta raqam bir nechta kartada bo'lsa shu tartibda tanlanadi */
const ROLE_ORDER: BotRole[] = ["CLIENT", "DRIVER", "SUPPLIER"];

/** Tasdiqlangan (o'ziniki) telefon bilan bog'laydi. Bitta Telegram - bitta karta. */
export async function linkByPhone(
  from: { id: number; username?: string },
  phone: string
): Promise<{ person: Person } | { person: null; staffCard: boolean }> {
  const found = await findByPhone(phone);
  const people = found
    .map((party) => ({ party, role: roleOf(party) }))
    .filter((p): p is Person => p.role !== null)
    .sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role));
  const person = people[0];
  if (!person) return { person: null, staffCard: found.some((p) => p.type === "EMPLOYEE") };

  await prisma.$executeRaw`
    UPDATE "Counterparty" SET metadata = metadata - 'telegram_id'
    WHERE id <> ${person.party.id} AND jsonb_typeof(metadata) = 'object' AND metadata->'telegram_id' = ${JSON.stringify(from.id)}::jsonb`;
  await patchMeta(person.party.id, { telegram_id: from.id, telegram_username: from.username ?? null, telegram_phone: phoneKey(phone) });
  return { person };
}

/**
 * ERPda telefon almashtirilganda: botga eski raqam bilan ulangan odam (masalan ketgan vakil) endi
 * qarz va buyurtmalarni ko'rmasligi kerak. Yangi raqam egasi botda /start bosib ulanadi.
 */
export async function unlinkIfPhoneChanged(
  before: { id: string; phone: string | null; phone2: string | null; metadata: unknown },
  after: { phone: string | null; phone2: string | null }
): Promise<boolean> {
  const meta = metaOf(before);
  if (!meta.telegram_id) return false;
  const now = [phoneKey(after.phone), phoneKey(after.phone2)];
  const old = [phoneKey(before.phone), phoneKey(before.phone2)].filter(Boolean);
  // Eski ulanishlarda raqam yozilmagan: kartadan raqam olib tashlangan bo'lsa - uziladi
  const gone = meta.telegram_phone ? !now.includes(meta.telegram_phone) : old.some((k) => !now.includes(k));
  if (!gone) return false;
  await prisma.$executeRaw`UPDATE "Counterparty" SET metadata = metadata - 'telegram_id' - 'telegram_phone' - 'order_draft' - 'widgets' WHERE id = ${before.id}`;
  return true;
}

/** Kontragentning Telegram chati (bog'lanmagan bo'lsa null) */
export const chatOf = (c: { metadata: unknown; deletedAt?: Date | null } | null | undefined): number | null => {
  const id = c && !c.deletedAt ? metaOf(c).telegram_id : undefined;
  return typeof id === "number" ? id : null;
};

/** Bosh ofis telefoni (Sozlamalar → Telegram). Kiritilmagan yoki namunadagi raqam bo'lsa - null. */
export async function officePhone(): Promise<string | null> {
  const s = await prisma.setting.findUnique({ where: { key: "company_info" } });
  const phone = (s?.value as { phone?: string } | null)?.phone?.trim() ?? "";
  return phoneKey(phone) && phoneKey(phone) !== "712000000" ? phone : null;
}
