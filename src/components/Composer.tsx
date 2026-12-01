"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, Check, ChevronDown, Cpu } from "lucide-react";
import { api, normalizeModels, type ModelItem } from "@/lib/api";

function ModelPicker({ provider, model }: { provider: string; model: string }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<ModelItem[] | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setErr("");
    try {
      setItems(normalizeModels(await api.models(provider || undefined)));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Modeller alınamadı");
      setItems([]);
    }
  }, [provider]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(load, 0);
    const onDoc = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { clearTimeout(t); document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open, load]);

  const pick = async (id: string) => {
    setOpen(false);
    try { await api.patchSettings({ ...(provider ? { provider } : {}), model: id }); } catch (e) { setErr(e instanceof Error ? e.message : ""); }
  };
  const shown = (items ?? []).filter((m) => m.label.toLowerCase().includes(q.toLowerCase()));

  return (
    <div ref={box} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex max-w-[11rem] items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-xs text-muted hover:bg-surface2 hover:text-fg sm:max-w-[16rem]"
      >
        <Cpu size={13} className="shrink-0" />
        <span className="truncate">{model || "model seç"}</span>
        <ChevronDown size={12} className="shrink-0" />
      </button>
      {open && (
        <div className="absolute bottom-full left-0 z-30 mb-2 w-72 max-w-[85vw] rounded-xl border border-line bg-surface p-2 shadow-[var(--shadow)]">
          <div className="mb-1 px-1 text-[11px] uppercase tracking-wide text-muted">{provider || "sağlayıcı"} modelleri</div>
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ara…" aria-label="Model ara" className="mb-1 w-full rounded-md border border-line bg-bg px-2 py-1 text-sm" />
          <ul role="listbox" aria-label="Modeller" className="max-h-60 overflow-y-auto">
            {items === null && <li className="px-2 py-2 text-xs text-muted">Yükleniyor…</li>}
            {err && <li className="px-2 py-2 text-xs text-err">{err}</li>}
            {items && !err && shown.length === 0 && <li className="px-2 py-2 text-xs text-muted">Model bulunamadı</li>}
            {shown.map((m) => (
              <li key={m.id} role="option" aria-selected={m.id === model}>
                <button onClick={() => pick(m.id)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-surface2">
                  <span className="min-w-0 flex-1 truncate">{m.label}{m.hint && <span className="ml-2 text-xs text-muted">{m.hint}</span>}</span>
                  {m.id === model && <Check size={14} className="text-accent" />}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export default function Composer({
  provider, model, running, disabled, draft, onDraftConsumed, onSend,
}: {
  provider: string;
  model: string;
  running: boolean;
  disabled: boolean;
  draft: string | null;
  onDraftConsumed: () => void;
  onSend: (text: string) => Promise<boolean> | boolean;
}) {
  const [text, setText] = useState("");
  const ta = useRef<HTMLTextAreaElement>(null);

  const grow = useCallback(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, []);

  useEffect(() => {
    if (draft == null) return;
    const t = setTimeout(() => { setText(draft); onDraftConsumed(); ta.current?.focus(); }, 0);
    return () => clearTimeout(t);
  }, [draft, onDraftConsumed]);
  useEffect(grow, [text, grow]);

  const submit = async () => {
    const t = text.trim();
    if (!t || disabled) return;
    setText("");
    const ok = await onSend(t);
    if (!ok) setText(t);
  };

  return (
    <div className="px-4 pb-4 pt-2">
      <div className="mx-auto w-full max-w-[760px] rounded-2xl border border-line bg-surface p-2 shadow-sm focus-within:border-accent">
        <textarea
          ref={ta}
          value={text}
          rows={1}
          disabled={disabled}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); }
          }}
          placeholder={running ? "Çalışma sürüyor — mesajın ek talimat olarak iletilir" : "Mesaj yaz…  (Enter gönder, Shift+Enter satır)"}
          aria-label="Mesaj"
          className="block max-h-60 w-full resize-none bg-transparent px-2 py-1.5 text-[0.95rem] outline-none placeholder:text-muted"
        />
        <div className="mt-1 flex items-center justify-between gap-2">
          <ModelPicker provider={provider} model={model} />
          <button
            onClick={() => void submit()}
            disabled={disabled || !text.trim()}
            aria-label="Gönder"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-accent-fg hover:bg-accent-hover"
          >
            <ArrowUp size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
