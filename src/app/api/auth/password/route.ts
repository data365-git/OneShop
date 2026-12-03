import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSession, hashPassword, revokeUserSessions, startSession, verifyPassword } from "@/lib/auth";
import { handleError, jsonErr, jsonOk } from "@/lib/api";
import { passwordProblem } from "@/lib/staff-core";

const Body = z.object({
  current: z.string().min(1, "Joriy parolni kiriting"),
  next: z.string().min(1, "Yangi parolni kiriting"),
});

/**
 * O'z parolini almashtirish (vaqtinchalik paroldan keyin majburiy). Boshqa
 * qurilmalardagi sessiyalar yopiladi, shu qurilmaga yangi token beriladi.
 */
export async function POST(req: Request) {
  try {
    const session = await getSession();
    if (!session) return jsonErr("Kirish talab qilinadi", 401, "UNAUTHORIZED");
    const body = Body.parse(await req.json());
    const user = await prisma.user.findUnique({ where: { id: session.id } });
    if (!user) return jsonErr("Foydalanuvchi topilmadi", 404);
    if (!(await verifyPassword(body.current, user.password))) {
      return jsonErr("Joriy parol noto'g'ri", 422, "WRONG_PASSWORD");
    }
    if (body.current === body.next) return jsonErr("Yangi parol eskisidan farq qilsin", 422, "SAME_PASSWORD");
    const problem = passwordProblem(body.next, user.username);
    if (problem) return jsonErr(problem, 422, "WEAK_PASSWORD");

    await prisma.user.update({
      where: { id: user.id },
      data: { password: await hashPassword(body.next), mustChangePassword: false },
    });
    await revokeUserSessions(user.id);
    await startSession({ ...session, mustChangePassword: false }, req);
    await prisma.log.create({
      data: { userId: user.id, screen: "/parolni-almashtirish", action: "UPDATE", description: `${user.username} parolini almashtirdi` },
    });
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
