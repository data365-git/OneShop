// OS-068 diagnostika: o'z Telegram/ovoz holati (har kim), rahbarlar holati (?leaders=1, settings.read).
// Faqat "bor/yo'q" va muammo matni qaytadi - kalitlarning o'zi hech qachon.
import { handleError, jsonOk, requireApiPermission, requireApiSession } from "@/lib/api";
import { leadersTelegramStatus, userTelegramStatus } from "@/lib/bot/status";

export async function GET(req: Request) {
  try {
    const me = await requireApiSession();
    const wantLeaders = new URL(req.url).searchParams.get("leaders") === "1";
    if (wantLeaders) await requireApiPermission("settings.read");
    const [mine, leaders] = await Promise.all([userTelegramStatus(me.id), wantLeaders ? leadersTelegramStatus() : Promise.resolve(null)]);
    return jsonOk({ me: mine, leaders });
  } catch (e) {
    return handleError(e);
  }
}
