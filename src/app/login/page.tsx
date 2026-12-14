import { Suspense } from "react";
import { cookies } from "next/headers";
import { LINK_COOKIE, LOGIN_COOKIE, getOpenChallenge } from "@/lib/two-factor";
import { linkUrl } from "@/lib/security/service";
import type { LoginState } from "./login-state";
import LoginClient from "./login-client";

export const dynamic = "force-dynamic";

/**
 * Tugallanmagan kirish bosqichini qayta yuklashdan keyin tiklaydi: telefonda
 * xodim Telegramga o'tib kodni o'qiydi, sahifa qayta yuklanadi - lekin kod
 * oynasi joyida qoladi (LoginChallenge + cookie).
 */
export default async function LoginPage() {
  const jar = await cookies();
  const ch = await getOpenChallenge(jar.get(LOGIN_COOKIE)?.value);
  let initial: LoginState = { stage: "password" };
  if (ch) {
    const token = jar.get(LINK_COOKIE)?.value;
    if (ch.purpose === "link" && token) initial = { stage: "link", name: ch.user.name, linkUrl: linkUrl(token) };
    else if (ch.purpose === "login" && !ch.verifiedAt) initial = { stage: "code", name: ch.user.name };
  }
  return (
    <Suspense fallback={<div className="min-h-dvh grid place-items-center p-6 bg-bg"><div className="w-full max-w-md panel p-8 h-[420px] animate-pulse" role="status" aria-label="Yuklanmoqda" /></div>}>
      <LoginClient initial={initial} />
    </Suspense>
  );
}
