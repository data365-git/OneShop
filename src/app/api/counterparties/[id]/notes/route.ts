import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiSession } from "@/lib/api";
import { canWriteParty } from "../../guard";
import { assertClientVisible } from "@/lib/client-scope";

// Kontragent izohi qo'shish
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiSession();
    const { id } = await params;
    const { text } = z.object({ text: z.string().trim().min(1, "Izoh matnini yozing").max(2000) }).parse(await req.json());
    const party = await prisma.counterparty.findUnique({ where: { id }, select: { type: true, deletedAt: true } });
    if (!party || party.deletedAt) return jsonErr("Kontragent topilmadi", 404);
    if (!canWriteParty(session, party.type)) throw new Error("FORBIDDEN");
    if (party.type === "CLIENT") await assertClientVisible(session, id);
    const note = await prisma.counterpartyNote.create({ data: { counterpartyId: id, text, createdBy: session.name ?? session.id } });
    return jsonOk({ note });
  } catch (e) {
    return handleError(e);
  }
}
