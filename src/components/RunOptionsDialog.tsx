"use client";
import { useEffect, useRef, useState } from "react";
import { Play, X } from "lucide-react";
import type { RunOptions } from "@/lib/types";

function Row({ id, label, hint, checked, set, refEl }: { id: string; label: string; hint: string; checked: boolean; set: (v: boolean) => void; refEl?: React.Ref<HTMLInputElement> }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-3 rounded-lg border border-line p-3 hover:bg-surface2">
      <input ref={refEl} id={id} type="checkbox" checked={checked} onChange={(e) => set(e.target.checked)} className="mt-1 h-4 w-4 accent-[var(--accent)]" />
      <span><span className="block text-sm font-medium">{label}</span><span className="block text-xs text-muted">{hint}</span></span>
    </label>
  
  );
}

export default function RunOptionsDialog({ onCancel, onStart }: { onCancel: () => void; onStart: (o: RunOptions) => void }) {
  const [full, setFull] = useState(false);
  const [sandbox, setSandbox] = useState(true);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    first.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [onCancel]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div role="dialog" aria-modal="true" aria-label="Çalıştırma seçenekleri" className="sheet-in w-full max-w-md rounded-t-2xl border border-line bg-surface p-5 shadow-[var(--shadow)] sm:rounded-2xl">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold">Çalıştırma seçenekleri</h2>
          <button onClick={onCancel} aria-label="Kapat" className="rounded p-1 text-muted hover:text-fg"><X size={18} /></button>
        </div>
        <div className="space-y-2">
          <Row id="opt-full" refEl={first} label="Full otonomi" hint="Ajan, izin sormadan ve deneme sınırı olmadan (tavana kadar) ilerler." checked={full} set={setFull} />
          <Row id="opt-sandbox" label="Sandbox" hint="Dosya ve komutlar proje klasörüyle sınırlı çalışır." checked={sandbox} set={setSandbox} />
        </div>
        {full && !sandbox && <p className="mt-3 rounded-lg bg-warn-soft px-3 py-2 text-xs text-warn">Dikkat: sandbox kapalıyken tam otonomi, proje dışına yazabilir.</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={onCancel} className="rounded-lg border border-line px-3.5 py-1.5 text-sm hover:bg-surface2">Vazgeç</button>
          <button onClick={() => onStart({ full_autonomy: full, sandbox })} className="flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 text-sm font-medium text-accent-fg hover:bg-accent-hover"><Play size={14} /> Başlat</button>
        </div>
      </div>
    </div>
  );
}
