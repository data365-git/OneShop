import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";

const SECRET = new TextEncoder().encode(
  process.env.JWT_SECRET ?? "dev-secret-change-me"
);
const COOKIE_NAME = "oneshop_token";

// Routes that DO NOT require auth
const PUBLIC = [
  "/login",
  "/api/auth/login",
  "/api/auth/logout",
  "/version.json", // yangi versiya banneri (components/update-banner.tsx)
  "/api/telegram/webhook", // Telegram calls without our cookies; secret token verifies.
  "/api/cron", // External scheduler calls without our cookies; CRON_SECRET verifies.
];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(p + "/"))) {
    return NextResponse.next();
  }
  // Allow Next internals and static
  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon") ||
    pathname.startsWith("/public")
  ) {
    return NextResponse.next();
  }

  const token = req.cookies.get(COOKIE_NAME)?.value;
  if (!token) {
    if (pathname.startsWith("/api")) {
      return NextResponse.json(
        { ok: false, error: { message: "Kirish kerak", code: "UNAUTHORIZED" } },
        { status: 401 }
      );
    }
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  try {
    await jwtVerify(token, SECRET);
    // Server komponent (layout)'ga joriy pathname'ni yuborish uchun header o'rnatamiz
    const headers = new Headers(req.headers);
    headers.set("x-pathname", pathname);
    return NextResponse.next({ request: { headers } });
  } catch {
    if (pathname.startsWith("/api")) {
      return NextResponse.json(
        { ok: false, error: { message: "Token noto'g'ri", code: "INVALID_TOKEN" } },
        { status: 401 }
      );
    }
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|woff|woff2|ttf)).*)",
  ],
};
