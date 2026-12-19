import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { unlinkIfPhoneChanged } from "@/lib/bot/identity";
import { ApiError, handleError, jsonErr, jsonOk, requireApiSession } from "@/lib/api";
import { clientDebt, formatDebt, hasDebt } from "@/lib/debts";
import { employeePatchBody, setEmployeeActive, updateEmployee } from "@/lib/staff";
import { canWriteParty } from "../guard";
import { assertClientVisible } from "@/lib/client-scope";
import { duplicatePhoneResponse, findPhoneDuplicate } from "../phone-check";

const Patch = z.object({
  name: z.string().trim().min(1).optional(),
  type: z.enum(["CLIENT", "SUPPLIER", "EMPLOYEE", "FOUNDER", "LENDER", "OTHER"]).optional(),
  phone: z.string().nullish(),
  phone2: z.string().nullish(),
  email: z.string().email().nullish().or(z.literal("")),
  telegram: z.string().nullish(),
  address: z.string().nullish(),
  inn: z.string().nullish(),
  status: z.enum(["active", "inactive"]).optional(),
  customerKind: z.enum(["RETAIL", "RESELLER"]).optional(),
  rating: z.number().int().min(1).max(5).nullish(),
  /** Boshlang'ich "biz qarzdormiz" qoldig'i - faqat ta'minotchi / kreditor */
  balanceValue: z.number().min(0).max(1e13).optional(),
  /** Arxivdan qaytarish */
  restore: z.boolean().optional(),
});

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiSession();
    const { id } = await params;
    const body = Patch.parse(await req.json());

    const before = await prisma.counterparty.findUnique({
      where: { id },
      include: { employee: { select: { counterpartyId: true } } },
    });
    if (!before) return jsonErr("Kontragent topilmadi", 404);
    if (!canWriteParty(session, before.type)) throw new Error("FORBIDDEN");
    if (before.type === "CLIENT") await assertClientVisible(session, id);

    if (body.restore) {
      if (!before.deletedAt) return jsonOk({ party: before });
      const party = await prisma.counterparty.update({ where: { id }, data: { deletedAt: null } });
      await prisma.log.create({
        data: { userId: session.id, screen: "/kontragentlar", action: "UPDATE", description: `Arxivdan qaytarildi: ${party.name}` },
      });
      return jsonOk({ party });
    }
    if (before.deletedAt) return jsonErr("Bu yozuv arxivda - avval uni arxivdan qaytaring", 409, "ARCHIVED");

    const effectiveType = body.type ?? before.type;

    // Tur o'zgarishi: tarixi bor yozuvning turini o'zgartirib bo'lmaydi - aks holda
    // u ro'yxatdan g'oyib bo'ladi, buyurtma/to'lovlari esa boshqa turga bog'liq qoladi.
    if (body.type && body.type !== before.type) {
      if (before.employee) {
        throw new ApiError("Xodim turini o'zgartirib bo'lmaydi. Xodimlar bo'limida \"Ishdan bo'shatish\" yoki o'chirishdan foydalaning.", 409, "TYPE_LOCKED");
      }
      const [orders, payments] = await Promise.all([
        prisma.order.count({ where: { clientId: id } }),
        prisma.payment.count({ where: { counterpartyId: id } }),
      ]);
      const why: string[] = [];
      if (orders) why.push(`${orders} ta buyurtma`);
      if (payments) why.push(`${payments} ta moliya operatsiyasi`);
      if (Math.abs(before.balanceValue) > 0.01) why.push("balans qoldig'i");
      if (why.length) {
        throw new ApiError(`Turini o'zgartirib bo'lmaydi: ${why.join(", ")} bog'langan. Yangi kontragent yarating.`, 409, "TYPE_LOCKED");
      }
    }

    if (body.phone !== undefined && body.phone) {
      const dup = await findPhoneDuplicate(body.phone, effectiveType, id);
      if (dup) return duplicatePhoneResponse(dup, effectiveType);
    }

    if (body.balanceValue !== undefined && !["SUPPLIER", "LENDER"].includes(effectiveType)) {
      throw new ApiError("Boshlang'ich qoldiq faqat ta'minotchi va kreditor uchun kiritiladi", 422, "BALANCE_NOT_ALLOWED");
    }

    // Xodim: ism, telegram va holat yagona yo'ldan o'tadi (akkaunt ham mos ravishda
    // yangilanadi, telegram takrorlanmaydi); qolganlari oddiy yo'l bilan.
    let name = body.name;
    let status = body.status;
    let telegram = body.telegram;
    if (before.employee) {
      if (body.name !== undefined || body.telegram !== undefined) {
        const patch = employeePatchBody.parse({
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.telegram !== undefined ? { telegram: body.telegram ?? "" } : {}),
        });
        await updateEmployee(id, patch, session);
      }
      if (body.status && body.status !== before.status) await setEmployeeActive(id, body.status === "active", session);
      name = undefined;
      status = undefined;
      telegram = undefined;
    }

    const patch: Record<string, unknown> = {};
    if (name) patch.name = name;
    if (body.type) patch.type = body.type;
    if (body.phone !== undefined) patch.phone = body.phone || null;
    if (body.phone2 !== undefined) patch.phone2 = body.phone2 || null;
    if (body.email !== undefined) patch.email = body.email || null;
    if (telegram !== undefined) patch.telegram = telegram || null;
    if (body.address !== undefined) patch.address = body.address || null;
    if (body.inn !== undefined) patch.inn = body.inn || null;
    if (status) patch.status = status;
    if (body.balanceValue !== undefined) patch.balanceValue = body.balanceValue;

    const party = await prisma.counterparty.update({ where: { id }, data: patch });
    // Telefon almashdi: eski raqam egasining botdagi kirishi yopiladi
    if (body.phone !== undefined || body.phone2 !== undefined) await unlinkIfPhoneChanged(before, party);

    // Tur o'zgarganda (tarixsiz yozuv) mos profil yaratiladi
    if (body.type && body.type !== before.type) {
      if (body.type === "CLIENT") {
        await prisma.clientProfile.upsert({ where: { counterpartyId: id }, create: { counterpartyId: id }, update: {} });
      } else if (body.type === "SUPPLIER") {
        await prisma.supplierProfile.upsert({ where: { counterpartyId: id }, create: { counterpartyId: id }, update: {} });
      } else if (body.type === "EMPLOYEE") {
        await prisma.employee.upsert({ where: { counterpartyId: id }, create: { counterpartyId: id }, update: {} });
      }
    }
    // Mijoz turi va reyting
    if (effectiveType === "CLIENT" && (body.customerKind !== undefined || body.rating !== undefined)) {
      await prisma.clientProfile.upsert({
        where: { counterpartyId: id },
        create: { counterpartyId: id, customerKind: body.customerKind ?? "RETAIL", rating: body.rating ?? null },
        update: {
          ...(body.customerKind !== undefined ? { customerKind: body.customerKind } : {}),
          ...(body.rating !== undefined ? { rating: body.rating } : {}),
        },
      });
    }
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: effectiveType === "CLIENT" ? `/mijozlar/${id}` : "/kontragentlar",
        action: "UPDATE",
        description: `Kontragent: ${party.name}${body.balanceValue !== undefined ? ` (boshlang'ich qoldiq: ${body.balanceValue})` : ""}`,
      },
    });
    return jsonOk({ party });
  } catch (e) {
    return handleError(e);
  }
}

// O'chirish - "arxivlash": yozuv bazadan o'chmaydi, faqat ro'yxatlardan
// yashiriladi (deletedAt) va "Arxivdagilar" filtrida qoladi (qaytarish mumkin).
// Eski buyurtma/to'lovlar tarixi buzilmaydi. Qarzi bor kontragent
// arxivlanmaydi - aks holda qarz hisobotlardan jimgina g'oyib bo'lardi.
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiSession();
    const { id } = await params;

    const party = await prisma.counterparty.findUnique({
      where: { id },
      include: { employee: { select: { userId: true } } },
    });
    if (!party || party.deletedAt) return jsonErr("Kontragent topilmadi", 404);
    if (!canWriteParty(session, party.type)) throw new Error("FORBIDDEN");
    if (party.type === "CLIENT") await assertClientVisible(session, id);

    if (party.employee) {
      return jsonErr(
        "Bu xodim - uni Xodimlar bo'limidan o'chiring yoki \"Ishdan bo'shating\" (tarix saqlanadi, akkaunt bloklanadi).",
        409,
        "IS_EMPLOYEE",
        { href: `/xodimlar/${id}` }
      );
    }
    if (Math.abs(party.balanceValue) > 0.01) {
      return jsonErr(
        `Balans nolga teng emas (${party.balanceValue.toLocaleString("ru-RU")} ${party.balanceCurrency}). Avval hisob-kitobni yoping, keyin arxivlang.`,
        409
      );
    }
    const debt = await clientDebt(prisma, id);
    if (hasDebt(debt.byCurrency)) {
      return jsonErr(
        `Buyurtmalar bo'yicha to'lanmagan qoldiq bor (${formatDebt(debt.byCurrency)}). Avval hisob-kitobni yoping, keyin arxivlang.`,
        409
      );
    }

    await prisma.counterparty.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: party.type === "CLIENT" ? `/mijozlar/${id}` : "/kontragentlar",
        action: "DELETE",
        description: `Kontragent arxivlandi: ${party.name}`,
      },
    });
    return jsonOk({ success: true });
  } catch (e) {
    return handleError(e);
  }
}
