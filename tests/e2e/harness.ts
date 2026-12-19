// Soxta Telegram: global fetch ushlab olinadi, Bot API qoidalari (uzunlik, HTML, tugmalar) tekshiriladi.
import { POST } from "@/app/api/telegram/webhook/route";

type Json = Record<string, unknown>;
export interface Call {
  method: string;
  body: Json;
  at: number;
}

export const calls: Call[] = [];
/** Qoidabuzarliklar: haqiqiy Telegram 400 qaytaradigan so'rovlar */
export const violations: string[] = [];
let nextMsg = 1000;
let nextUpdate = 1;

export const net = {
  /** Keyingi chaqiruvlar uchun maxsus javob: metod -> funksiya (null = odatiy) */
  override: null as null | ((method: string, body: Json) => Response | Promise<Response> | null),
  transcript: "" as string | Error,
  ai: null as Json | Error | null,
  fileFails: false,
  /** Telegram javob kechikishi, ms */
  latency: 0,
};

const ALLOWED = new Set(["b", "strong", "i", "em", "u", "s", "a", "code", "pre", "blockquote", "tg-spoiler", "tg-emoji"]);

function checkHtml(html: string, where: string) {
  const stack: string[] = [];
  for (const m of html.matchAll(/<(\/?)([a-zA-Z-]+)([^>]*)>/g)) {
    const tag = m[2].toLowerCase();
    if (!ALLOWED.has(tag)) return violations.push(`${where}: <${tag}> ruxsat etilmagan`);
    if (!m[1]) stack.push(tag);
    else if (stack.pop() !== tag) return violations.push(`${where}: </${tag}> mos emas`);
  }
  if (stack.length) violations.push(`${where}: yopilmagan <${stack.join(">,<")}>`);
  const bare = html.replace(/<\/?[a-zA-Z-]+[^>]*>/g, "");
  if (/[<>]/.test(bare)) violations.push(`${where}: ekranlanmagan < yoki >`);
}

function validate(method: string, b: Json): string | null {
  const before = violations.length;
  const text = b.text as string | undefined;
  if (method === "sendMessage" || method === "editMessageText") {
    if (!text) violations.push(`${method}: matn bo'sh`);
    else {
      if (text.replace(/<[^>]+>/g, "").length > 4096) violations.push(`${method}: matn 4096 dan uzun`);
      if (b.parse_mode === "HTML") checkHtml(text, method);
    }
  }
  if (method === "answerCallbackQuery" && text && text.length > 200) violations.push("answerCallbackQuery: matn 200 dan uzun");
  if (method === "sendWidget") {
    const html = String(b.html ?? "");
    if (Buffer.byteLength(html) > 32768) violations.push("sendWidget: html 32 KB dan katta");
    for (const f of ["public_data", "chat_data"]) {
      if (typeof b[f] === "string" && Buffer.byteLength(b[f] as string) > 1024) violations.push(`sendWidget: ${f} 1024 baytdan katta`);
    }
    if (!b.caption) violations.push("sendWidget: izoh (caption) yo'q");
  }
  const rm = b.reply_markup as { inline_keyboard?: Json[][]; keyboard?: Json[][] } | undefined;
  for (const row of [...(rm?.inline_keyboard ?? []), ...(rm?.keyboard ?? [])]) {
    if (!row.length) violations.push(`${method}: bo'sh tugma qatori`);
    for (const btn of row) {
      if (!btn.text) violations.push(`${method}: nomsiz tugma`);
      const cd = btn.callback_data as string | undefined;
      if (cd !== undefined && (Buffer.byteLength(cd) < 1 || Buffer.byteLength(cd) > 64)) violations.push(`${method}: callback_data ${cd}`);
      if (btn.style && !["danger", "success", "primary"].includes(String(btn.style))) violations.push(`${method}: style ${btn.style}`);
    }
  }
  return violations.length > before ? violations[violations.length - 1] : null;
}

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });

function wait(ms: number, signal?: AbortSignal | null) {
  return new Promise<void>((res, rej) => {
    const t = setTimeout(res, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      rej(signal.reason);
    });
  });
}

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  if (url.includes("/file/bot")) {
    if (net.fileFails) return new Response("x", { status: 500, statusText: "fail" });
    return new Response(new Uint8Array([1, 2, 3]));
  }
  const tg = /\/bot[^/]+\/(\w+)$/.exec(url);
  if (tg) {
    const method = tg[1];
    const body = init?.body ? (JSON.parse(String(init.body)) as Json) : {};
    calls.push({ method, body, at: Date.now() });
    if (net.latency) await wait(net.latency, init?.signal);
    const o = net.override ? await net.override(method, body) : null;
    if (o) return o;
    const bad = validate(method, body);
    if (bad) return json({ ok: false, error_code: 400, description: `Bad Request: ${bad}` }, 400);
    if (method === "getFile") return json({ ok: true, result: { file_path: "voice/1.oga" } });
    if (/^send(Message|Widget|Photo|RichMessage)/.test(method)) {
      return json({ ok: true, result: { message_id: nextMsg++, chat: { id: body.chat_id } } });
    }
    return json({ ok: true, result: true });
  }
  if (url.includes("openrouter.ai")) {
    if (net.transcript instanceof Error) return json({ error: { message: net.transcript.message } }, 500);
    return json({ choices: [{ message: { content: net.transcript } }] });
  }
  if (url.includes("generativelanguage")) {
    if (net.ai instanceof Error || net.transcript instanceof Error || !net.ai) return json({ error: { message: "ai down" } }, 500);
    return json({ candidates: [{ content: { parts: [{ text: JSON.stringify(net.ai) }] } }] });
  }
  throw new Error(`Kutilmagan so'rov: ${url}`);
}) as typeof fetch;

export function reset() {
  calls.length = 0;
  violations.length = 0;
  net.override = null;
  net.transcript = "";
  net.ai = null;
  net.fileFails = false;
  net.latency = 0;
}

async function post(update: Json, secret = "e2e-secret") {
  return POST(
    new Request("http://erp.test/api/telegram/webhook", {
      method: "POST",
      headers: { "x-telegram-bot-api-secret-token": secret, "content-type": "application/json" },
      body: JSON.stringify(update),
    })
  );
}

export const rawPost = post;
export const newUpdateId = () => 10_000_000 + nextUpdate++ + Math.floor(Math.random() * 1e9);

const from = (id: number) => ({ id, is_bot: false, first_name: "Sinov", username: `u${id}` });

export const bot = {
  text: (id: number, text: string, chat: Json = { id, type: "private" }) =>
    post({ update_id: newUpdateId(), message: { message_id: nextMsg++, from: from(id), chat, text } }),
  contact: (id: number, phone: string, owner: number | undefined = id) =>
    post({
      update_id: newUpdateId(),
      message: { message_id: nextMsg++, from: from(id), chat: { id, type: "private" }, contact: { phone_number: phone, first_name: "S", user_id: owner } },
    }),
  voice: (id: number, transcript: string, duration = 4) => {
    net.transcript = transcript;
    return post({
      update_id: newUpdateId(),
      message: { message_id: nextMsg++, from: from(id), chat: { id, type: "private" }, voice: { file_id: "f", duration, mime_type: "audio/ogg", file_size: 9000 } },
    });
  },
  tap: (id: number, data: string, messageId = 5000) =>
    post({
      update_id: newUpdateId(),
      callback_query: { id: `cb${nextUpdate++}`, from: from(id), data, message: { message_id: messageId, chat: { id, type: "private" } } },
    }),
  widget: (id: number, data: string, messageId: number) =>
    post({
      update_id: newUpdateId(),
      widget_query: { id: `wq${nextUpdate++}`, from: from(id), chat: { id, type: "private" }, message_id: messageId, chat_instance: "1", type: { type: "data" }, data },
    }),
};

const plain = (s: unknown) => String(s ?? "").replace(/<[^>]+>/g, "").replace(/[  ]/g, " ");

/** Chatga ko'ringan barcha matnlar (yangi + tahrirlangan) */
export function seen(chat: number | string): string {
  return calls
    .filter((c) => String(c.body.chat_id) === String(chat) && (c.body.text || c.body.caption))
    .map((c) => plain(c.body.text ?? c.body.caption))
    .join("\n---\n");
}
export const toasts = () => calls.filter((c) => c.method === "answerCallbackQuery").map((c) => String(c.body.text ?? ""));

type Btn = { text: string; callback_data?: string; url?: string; style?: string; disabled?: unknown };
/** Oxirgi xabardagi inline tugmalar */
export function buttons(chat: number | string): Btn[] {
  for (let i = calls.length - 1; i >= 0; i--) {
    const c = calls[i];
    if (String(c.body.chat_id) !== String(chat)) continue;
    const k = (c.body.reply_markup as { inline_keyboard?: Btn[][] } | undefined)?.inline_keyboard;
    if (k && k.length) return k.flat();
  }
  return [];
}
export function btn(chat: number | string, re: RegExp): string {
  const b = buttons(chat).find((x) => re.test(x.text) && x.callback_data);
  if (!b) throw new Error(`Tugma topilmadi ${re}: ${buttons(chat).map((x) => x.text).join(" | ")}`);
  return b.callback_data!;
}
/** Fonda ketayotgan ishlar tugashini kutish */
export async function settle(ms = 150) {
  await new Promise((r) => setTimeout(r, ms));
}
export async function until(fn: () => boolean | Promise<boolean>, ms = 5000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("Kutilgan holat yuz bermadi");
}
