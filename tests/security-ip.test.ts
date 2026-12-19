import { describe, expect, it } from "vitest";
import { cleanIp, clientIpFromHeaders, isPrivateIp, trustedHops } from "@/lib/security/ip";
import { placeOfIp } from "@/lib/security/devices";

const h = (o: Record<string, string>) => ({ get: (k: string) => o[k.toLowerCase()] ?? null });

describe("mijoz IP manzili (qurilmalar jurnali joyi)", () => {
  it("birinchi ommaviy IP olinadi, ichki (proksi) o'tkazib yuboriladi", () => {
    expect(clientIpFromHeaders(h({ "x-forwarded-for": "10.0.0.5, 85.115.1.2, 100.64.0.2" }))).toBe("85.115.1.2");
    expect(clientIpFromHeaders(h({ "x-forwarded-for": "192.168.1.9" }))).toBe("192.168.1.9");
    expect(clientIpFromHeaders(h({ "x-real-ip": "8.8.8.8" }))).toBe("8.8.8.8");
    expect(clientIpFromHeaders(h({}))).toBeNull();
  });
  it("TRUSTED_PROXY_HOPS: soxta birinchi qiymatga ishonilmaydi, oxiridan hisoblanadi", () => {
    const hs = h({ "x-forwarded-for": "1.1.1.1, 85.115.1.2" });
    expect(clientIpFromHeaders(hs)).toBe("1.1.1.1");
    expect(clientIpFromHeaders(hs, 1)).toBe("85.115.1.2");
    expect(clientIpFromHeaders(h({ "x-forwarded-for": "9.9.9.9" }), 3)).toBe("9.9.9.9");
  });
  it("port va IPv6 qavslari tozalanadi, axlat rad etiladi", () => {
    expect(cleanIp("1.2.3.4:5678")).toBe("1.2.3.4");
    expect(cleanIp("[2001:db8::1]:443")).toBe("2001:db8::1");
    expect(cleanIp("<script>")).toBeNull();
    expect(cleanIp("  ")).toBeNull();
  });
  it("trustedHops: faqat 1-9 butun son", () => {
    expect(trustedHops("1")).toBe(1);
    expect(trustedHops("0")).toBe(0);
    expect(trustedHops("abc")).toBe(0);
    expect(trustedHops(undefined)).toBe(0);
    expect(trustedHops("50")).toBe(0);
  });
  it("ichki IP lar", () => {
    for (const ip of ["10.1.1.1", "127.0.0.1", "172.16.0.1", "192.168.0.7", "100.64.1.1", "::1", "::ffff:127.0.0.1"]) expect(isPrivateIp(ip), ip).toBe(true);
    for (const ip of ["8.8.8.8", "85.115.1.2", "172.32.0.1"]) expect(isPrivateIp(ip), ip).toBe(false);
  });
  it("joy: ichki IP 'Mahalliy tarmoq', IP yo'q 'Noma'lum joy'", () => {
    expect(placeOfIp("127.0.0.1")).toBe("Mahalliy tarmoq");
    expect(placeOfIp(null)).toBe("Noma'lum joy");
  });
});
