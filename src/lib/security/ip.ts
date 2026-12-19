// Mijoz IP manzilini so'rov sarlavhalaridan olish. Bog'liqliksiz (testlanadi).
//
// Muammo: `x-forwarded-for` ning BIRINCHI qiymatini mijozning o'zi yuborishi
// mumkin (soxta), proksi esa ro'yxat oxiriga o'z ulanishini qo'shadi. Birinchi
// qiymat ichki (10.x, 127.x) bo'lsa - "Mahalliy", noto'g'ri bo'lsa - boshqa
// joy ko'rinadi (qurilmalar jurnalida noto'g'ri shahar shundan).

export function isPrivateIp(ip: string): boolean {
  const v4 = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(v4)) {
    const [a = 0, b = 0] = v4.split(".").map(Number);
    return (
      a === 10 ||
      a === 127 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      a === 0
    );
  }
  const lower = ip.toLowerCase();
  return lower === "::1" || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80");
}

/** "1.2.3.4:5678" -> "1.2.3.4"; "[::1]:80" -> "::1"; bo'sh/yaroqsiz -> null */
export function cleanIp(raw: string | null | undefined): string | null {
  let v = (raw ?? "").trim();
  if (!v) return null;
  const br = v.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (br) v = br[1]!;
  else if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(v)) v = v.slice(0, v.lastIndexOf(":"));
  if (!/^[0-9a-fA-F:.]+$/.test(v)) return null;
  return v;
}

/**
 * `hops` - ishonchli proksilar soni (TRUSTED_PROXY_HOPS). Berilsa, mijoz IP
 * ro'yxatning OXIRIDAN hisoblanadi (oxirgi proksi ko'rgan manzil) - soxta
 * sarlavhadan himoya. Berilmasa: birinchi OMMAVIY (ichki bo'lmagan) manzil.
 */
export function clientIpFromHeaders(h: { get(name: string): string | null }, hops = 0): string | null {
  const chain = (h.get("x-forwarded-for") ?? "")
    .split(",")
    .map((x) => cleanIp(x))
    .filter((x): x is string => !!x);
  const real = cleanIp(h.get("x-real-ip"));
  if (hops > 0 && chain.length > 0) {
    const picked = chain[Math.max(0, chain.length - hops)];
    if (picked) return picked;
  }
  const firstPublic = chain.find((ip) => !isPrivateIp(ip));
  if (firstPublic) return firstPublic;
  if (real && !isPrivateIp(real)) return real;
  return chain[0] ?? real ?? null;
}

/** TRUSTED_PROXY_HOPS muhit o'zgaruvchisi (butun son, 0 = o'chiq) */
export function trustedHops(raw: string | undefined = process.env.TRUSTED_PROXY_HOPS): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 && n < 10 ? n : 0;
}
