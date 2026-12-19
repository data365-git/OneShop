"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, CircleHelp, Search, Send, X } from "lucide-react";
import IconButton from "@/components/icon-button";
import Field from "@/components/field";
import { HELP_SECTIONS, searchHelp, type HelpArticle } from "@/lib/help-content";

/**
 * Tepa paneldagi "?" belgisi: bosilsa o'ng tomondan yordam paneli ochiladi -
 * bilimlar bazasi (bo'limlar, qidiruv) va "Savol yuborish" formasi.
 */
export default function HelpButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton
        size="lg"
        icon={<CircleHelp size={18} />}
        label="Yordam"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        data-help-open
      />
      {/* Tepa panelda backdrop-blur bor: ichidagi fixed oyna panelga nisbatan joylashib qoladi, shuning uchun body'ga */}
      {open && createPortal(<HelpPanel onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function HelpPanel({ onClose }: { onClose: () => void }) {
  const pathname = usePathname();
  const [q, setQ] = useState("");
  const [article, setArticle] = useState<HelpArticle | null>(null);
  const [asking, setAsking] = useState(false);
  const found = useMemo(() => searchHelp(q), [q]);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    searchRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="help-panel fixed inset-0 z-[60] flex justify-end bg-scrim"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Yordam"
        className="h-full w-full sm:max-w-md bg-panel border-l border-border shadow-pop flex flex-col animate-slideIn"
      >
        <div className="flex items-center gap-2 px-5 py-4 border-b border-border">
          {article && (
            <IconButton size="sm" icon={<ArrowLeft size={16} />} label="Ro'yxatga qaytish" onClick={() => setArticle(null)} />
          )}
          <h2 className="text-lg font-bold flex-1">Yordam</h2>
          <IconButton size="sm" icon={<X size={16} />} label="Yopish" onClick={onClose} />
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {article ? (
            <ArticleView article={article} onNavigate={onClose} />
          ) : (
            <>
              <div className="relative">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft" aria-hidden />
                <input
                  ref={searchRef}
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Qidirish: masalan, kirim, chek, kurs..."
                  aria-label="Bilimlar bazasidan qidirish"
                  className="w-full h-11 pl-9 pr-3 rounded-xl border border-border bg-panel text-sm"
                />
              </div>

              {found.length === 0 ? (
                <div className="text-sm text-ink-soft py-6 text-center" data-help-empty>
                  <p className="font-semibold text-ink mb-1">Hech narsa topilmadi</p>
                  <p>Boshqa so&apos;z bilan qidiring yoki pastdan savol yuboring.</p>
                </div>
              ) : (
                HELP_SECTIONS.map((sec) => {
                  const items = found.filter((a) => a.section === sec);
                  if (items.length === 0) return null;
                  return (
                    <section key={sec}>
                      <h3 className="text-xs font-bold uppercase tracking-wide text-ink-soft mb-1.5">{sec}</h3>
                      <ul className="space-y-1">
                        {items.map((a) => (
                          <li key={a.id}>
                            <button
                              type="button"
                              onClick={() => setArticle(a)}
                              className="w-full text-left px-3 py-2.5 rounded-xl border border-border hover:bg-panel-2 text-[13px] font-semibold"
                            >
                              {a.title}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                })
              )}
              <p className="text-xs text-ink-soft">Video darsliklar tayyor bo&apos;lgach shu yerga qo&apos;shiladi.</p>
            </>
          )}
        </div>

        <div className="border-t border-border px-5 py-3 max-h-[60%] overflow-y-auto">
          {asking ? (
            <AskForm pageUrl={pathname} onClose={() => setAsking(false)} initial={q} />
          ) : (
            <button type="button" onClick={() => setAsking(true)} className="btn-primary w-full h-11" data-action="ask">
              <Send size={15} /> Savol yuborish
            </button>
          )}
        </div>
      </aside>
    </div>
  );
}

function ArticleView({ article, onNavigate }: { article: HelpArticle; onNavigate: () => void }) {
  return (
    <article>
      <p className="text-xs font-bold uppercase tracking-wide text-ink-soft">{article.section}</p>
      <h3 className="text-lg font-bold mt-1 mb-3">{article.title}</h3>
      <ol className="space-y-2.5 list-decimal pl-5 text-[13px] leading-relaxed">
        {article.steps.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
      {article.href && (
        <Link href={article.href} onClick={onNavigate} className="btn-soft mt-4 inline-flex">
          Sahifaga o&apos;tish
        </Link>
      )}
    </article>
  );
}

function AskForm({ pageUrl, onClose, initial }: { pageUrl: string; onClose: () => void; initial: string }) {
  const [message, setMessage] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function submit() {
    if (busy) return;
    if (message.trim().length < 5) return setError("Savolingizni yozing (kamida 5 ta belgi)");
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/help/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: message.trim(), pageUrl }),
      });
      const data = await res.json().catch(() => null);
      if (!data?.ok) throw new Error(data?.error?.message ?? "Yuborib bo'lmadi");
      setSent(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Yuborib bo'lmadi");
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <div className="text-sm space-y-2" role="status" data-help-sent>
        <p className="font-semibold text-success">Savolingiz yuborildi.</p>
        <p className="text-ink-soft">Rahbariyatga xabar ketdi, javob tez orada beriladi.</p>
        <button type="button" onClick={onClose} className="btn-soft h-10">
          Yopish
        </button>
      </div>
    );
  }
  return (
    <div className="space-y-2.5">
      <Field label="Savolingiz" required error={error}>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={4}
          autoFocus
          maxLength={2000}
          placeholder="Nima bilan yordam kerak?"
          className="w-full px-3 py-2 rounded-xl border border-border bg-panel text-sm"
        />
      </Field>
      <div className="flex items-center gap-2">
        <button type="button" onClick={onClose} className="btn-soft h-10">
          Bekor qilish
        </button>
        <button type="button" onClick={submit} disabled={busy} className="btn-primary h-10 ml-auto" data-action="send">
          <Send size={14} /> {busy ? "Yuborilmoqda..." : "Yuborish"}
        </button>
      </div>
    </div>
  );
}
