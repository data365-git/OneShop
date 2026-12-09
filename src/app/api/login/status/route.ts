import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { LOGIN_COOKIE } from "@/lib/two-factor";
import { loginStepStatus } from "@/lib/security/service";

/** Kirish sahifasining "Telegramni ulash" bosqichi so'raydi: /start bosildimi? */
export async function GET() {
  const cid = (await cookies()).get(LOGIN_COOKIE)?.value;
  return NextResponse.json({ status: await loginStepStatus(cid) });
}
