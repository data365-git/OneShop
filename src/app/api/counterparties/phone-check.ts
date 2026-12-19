import { Prisma, type CounterpartyType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { jsonErr } from "@/lib/api";

const TYPE_WORD: Record<CounterpartyType, string> = {
  CLIENT: "mijoz",
  SUPPLIER: "ta'minotchi",
  EMPLOYEE: "xodim",
  FOUNDER: "ta'sischi",
  LENDER: "kreditor",
  OTHER: "kontragent",
};

/** Telefonning oxirgi 9 raqami (formatdan qat'i nazar) shu turdagi boshqa yozuvda bormi */
export async function findPhoneDuplicate(phone: string | null | undefined, type: CounterpartyType, excludeId?: string) {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length < 9) return null;
  const last9 = digits.slice(-9);
  const rows = await prisma.$queryRaw<{ id: string; name: string }[]>`
    SELECT id, name FROM "Counterparty"
    WHERE "deletedAt" IS NULL
      AND type = ${type}::"CounterpartyType"
      AND phone IS NOT NULL
      AND right(regexp_replace(phone, '[^0-9]', '', 'g'), 9) = ${last9}
      ${excludeId ? Prisma.sql`AND id <> ${excludeId}` : Prisma.empty}
    LIMIT 1`;
  return rows[0] ?? null;
}

export function duplicatePhoneResponse(dup: { id: string; name: string }, type: CounterpartyType) {
  const href = type === "CLIENT" ? `/mijozlar/${dup.id}` : type === "EMPLOYEE" ? `/xodimlar/${dup.id}` : `/kontragentlar/${dup.id}`;
  return jsonErr(`Bu telefon bilan ${TYPE_WORD[type]} bor: ${dup.name}`, 409, "DUPLICATE_PHONE", { existingId: dup.id, existingName: dup.name, existingHref: href });
}
