import { prisma } from "@/lib/prisma";
import { handleError, jsonOk, requireApiSession } from "@/lib/api";
import { counterpartyIdsByPhone } from "@/lib/phone-search";
import { hasPermission } from "@/lib/auth";

// Mijoz tanlagichlar (Kassa, Yangi buyurtma) uchun serverda qidiruv:
//   GET /api/clients?q=ali&take=20  ->  { clients: [{ id, name, phone, companyName }] }
// Ism yoki telefon bo'yicha; eng ko'pi 50 ta. Kassa yoki buyurtma bilan
// ishlay oladigan har kim foydalanadi (sahifalar ham shu ro'yxatni ko'radi).
const READERS = ["pos.read", "pos.write", "orders.read", "orders.write", "clients.read", "counterparties.read"];

export async function GET(req: Request) {
  try {
    const session = await requireApiSession();
    if (!READERS.some((p) => hasPermission(session, p))) throw new Error("FORBIDDEN");
    const url = new URL(req.url);
    const q = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
    const takeRaw = Number(url.searchParams.get("take") ?? 20);
    const take = Math.min(50, Math.max(1, Number.isFinite(takeRaw) ? Math.floor(takeRaw) : 20));
    const phoneIds = q ? await counterpartyIdsByPhone(q) : [];
    const clients = await prisma.counterparty.findMany({
      where: {
        type: "CLIENT",
        deletedAt: null,
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: "insensitive" as const } },
                { companyName: { contains: q, mode: "insensitive" as const } },
                { phone: { contains: q } },
                ...(phoneIds.length ? [{ id: { in: phoneIds } }] : []),
              ],
            }
          : {}),
      },
      orderBy: q ? { name: "asc" } : { createdAt: "desc" },
      select: { id: true, name: true, phone: true, companyName: true },
      take,
    });
    return jsonOk({ clients });
  } catch (e) {
    return handleError(e);
  }
}
