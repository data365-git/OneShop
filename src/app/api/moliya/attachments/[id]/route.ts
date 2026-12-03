import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, requireApiPermission } from "@/lib/api";

// Biriktirilgan chek / hisob-faktura
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireApiPermission("finance.read");
    const { id } = await params;
    const att = await prisma.paymentAttachment.findUnique({ where: { id } });
    if (!att) return jsonErr("Fayl topilmadi", 404, "ATTACHMENT_NOT_FOUND");
    const download = new URL(req.url).searchParams.get("download") === "1";
    const safeName = encodeURIComponent(att.name);
    return new Response(new Uint8Array(att.data), {
      headers: {
        "Content-Type": att.mime,
        "Content-Length": String(att.size),
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename*=UTF-8''${safeName}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (e) {
    return handleError(e);
  }
}
