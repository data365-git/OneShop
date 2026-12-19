import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { looksLikePhone, phoneDigits } from "./phone-search-core";

/**
 * Telefon (phone yoki phone2) bo'yicha mos kontragent id lari - bazada saqlangan
 * format (probel, tire, +998) qanday bo'lishidan qat'i nazar. Qidiruv telefonga
 * o'xshamasa bo'sh ro'yxat.
 */
export async function counterpartyIdsByPhone(q: string): Promise<string[]> {
  if (!looksLikePhone(q)) return [];
  const d = phoneDigits(q);
  const rows = await prisma.$queryRaw<{ id: string }[]>(Prisma.sql`
    SELECT id FROM "Counterparty"
    WHERE regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g') LIKE ${"%" + d + "%"}
       OR regexp_replace(coalesce(phone2, ''), '[^0-9]', '', 'g') LIKE ${"%" + d + "%"}
    LIMIT 500`);
  return rows.map((r) => r.id);
}
