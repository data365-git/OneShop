import { prisma } from "@/lib/prisma";
import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { undoBatch } from "@/lib/catalog-import";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const { id } = await params;
    return jsonOk(await undoBatch(prisma, id, session.id));
  } catch (e) {
    return handleError(e);
  }
}
