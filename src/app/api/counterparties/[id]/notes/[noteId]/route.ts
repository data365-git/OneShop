import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiSession } from "@/lib/api";
import { canWriteParty } from "../../../guard";
import { assertClientVisible } from "@/lib/client-scope";

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string; noteId: string }> }) {
  try {
    const session = await requireApiSession();
    const { id, noteId } = await params;
    const note = await prisma.counterpartyNote.findUnique({
      where: { id: noteId },
      include: { counterparty: { select: { type: true } } },
    });
    if (!note || note.counterpartyId !== id) return jsonErr("Izoh topilmadi", 404);
    if (!canWriteParty(session, note.counterparty.type)) throw new Error("FORBIDDEN");
    if (note.counterparty.type === "CLIENT") await assertClientVisible(session, id);
    await prisma.counterpartyNote.delete({ where: { id: noteId } });
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
