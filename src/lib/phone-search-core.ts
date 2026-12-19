// Telefon qidiruvi: probel, tire, qavs va +998 farqi hisobga olinmaydi.
// "+998 91 234 56 78", "91-234-56-78", "912345678", "0912345678" - hammasi bitta raqam.

/** Qidiruv matnidan faqat raqamlar; mahalliy "0" prefiks tashlanadi. Raqam yo'q yoki juda qisqa bo'lsa "" */
export function phoneDigits(q: string): string {
  let d = q.replace(/\D/g, "");
  if (d.length >= 9 && d.startsWith("0")) d = d.slice(1);
  return d.length >= 2 ? d : "";
}

/** Qidiruv matni telefonga o'xshaydimi (harf yo'q, kamida 2 raqam) */
export function looksLikePhone(q: string): boolean {
  return /^[\d\s+\-().]+$/.test(q.trim()) && phoneDigits(q) !== "";
}

/** Saqlangan telefon qidiruv raqamini o'z ichiga oladimi (format farqi e'tiborsiz) */
export function phoneMatches(stored: string | null | undefined, q: string): boolean {
  const d = phoneDigits(q);
  if (!d || !stored) return false;
  return stored.replace(/\D/g, "").includes(d);
}
