// Klient komponentlar uchun yagona fetch: har doim { ok, message, href } qaytaradi,
// tarmoq xatosi ham tushunarli matn bo'ladi (jim yutilmaydi).
export type CallResult<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; message: string; href?: string };

export async function callApi<T = unknown>(url: string, method: string, body?: unknown): Promise<CallResult<T>> {
  try {
    const res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await res.json().catch(() => null);
    if (!json) return { ok: false, message: "Server javobi noto'g'ri" };
    if (!json.ok) return { ok: false, message: json.error?.message ?? "Xatolik yuz berdi", href: json.error?.existingHref ?? json.error?.href };
    return { ok: true, data: json.data as T };
  } catch {
    return { ok: false, message: "Server bilan ulanib bo'lmadi" };
  }
}
