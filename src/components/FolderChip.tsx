"use client";
import { useEffect, useRef, useState } from "react";
import { FolderOpen } from "lucide-react";

export default function FolderChip({ dir, disabled, onApply }: { dir: string; disabled: boolean; onApply: (path: string, create: boolean) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [val, setVal] = useState("");
  const [create, setCreate] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open]);
  const short = dir ? dir.replace(/[\\/]+$/, "").split(/[\\/]/).slice(-2).join("/") : "klasör seç";
  return (
    <div ref={box} className="relative min-w-0">
      <button onClick={() => { setVal(dir); setOpen((o) => !o); }} title={dir} aria-haspopup="dialog" aria-expanded={open} className="flex max-w-full items-center gap-1.5 rounded-md px-2 py-1 font-mono text-xs text-muted hover:bg-surface2 hover:text-fg">
        <FolderOpen size={14} className="shrink-0" /><span className="truncate">{short}</span>
      </button>
      {open && (
        <div role="dialog" aria-label="Proje klasörü" className="absolute left-0 top-full z-30 mt-1 w-[min(22rem,90vw)] rounded-xl border border-line bg-surface p-3 shadow-[var(--shadow)]">
          <label className="mb-1 block text-xs text-muted" htmlFor="folder-input">Proje klasörü (CLI /cd ile aynı kurallar)</label>
          <input id="folder-input" autoFocus value={val} onChange={(e) => setVal(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void onApply(val.trim(), create).then((ok) => ok && setOpen(false)); }} className="w-full rounded-md border border-line bg-bg px-2 py-1.5 font-mono text-xs" />
          <label className="mt-2 flex items-center gap-2 text-xs"><input type="checkbox" checked={create} onChange={(e) => setCreate(e.target.checked)} className="accent-[var(--accent)]" /> Yoksa oluştur</label>
          {disabled && <p className="mt-2 text-xs text-warn">Çalışma sürerken klasör değiştirilemez.</p>}
          <div className="mt-3 flex justify-end">
            <button disabled={disabled || !val.trim()} onClick={() => void onApply(val.trim(), create).then((ok) => ok && setOpen(false))} className="rounded-lg bg-accent px-3 py-1 text-xs font-medium text-accent-fg hover:bg-accent-hover">Uygula</button>
          </div>
        </div>
      )}
    </div>
  );
}
