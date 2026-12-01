"use client";
import { useState } from "react";
import { FolderOpen, Plus, X } from "lucide-react";
import type { SessionSummary } from "@/lib/types";

const base = (p: string) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;

export default function Sidebar({
  sessions, activeId, onSelect, onNew, onClose,
}: {
  sessions: SessionSummary[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: (dir?: string) => void;
  onClose: () => void;
}) {
  const [dir, setDir] = useState("");
  const [showDir, setShowDir] = useState(false);
  const sorted = [...sessions].sort((a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""));
  return (
    <nav aria-label="Oturumlar" className="flex h-full w-full flex-col bg-soft">
      <div className="flex items-center justify-between gap-2 p-3">
        <span className="text-sm font-semibold tracking-tight">MYF</span>
        <button onClick={onClose} className="rounded p-1 text-muted hover:text-fg md:hidden" aria-label="Kenar çubuğunu kapat"><X size={18} /></button>
      </div>
      <div className="px-3 pb-2">
        <button
          onClick={() => (showDir ? onNew(dir.trim() || undefined) : onNew())}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm font-medium text-accent-fg hover:bg-accent-hover"
        >
          <Plus size={16} /> Yeni oturum
        </button>
        <button onClick={() => setShowDir((v) => !v)} className="mt-1.5 flex items-center gap-1 text-xs text-muted hover:text-fg">
          <FolderOpen size={13} /> {showDir ? "Klasör seçimini gizle" : "Proje klasörü ile"}
        </button>
        {showDir && (
          <input
            value={dir}
            onChange={(e) => setDir(e.target.value)}
            placeholder="/yol/proje (boşsa otomatik)"
            aria-label="Proje klasörü"
            className="mt-1.5 w-full rounded-md border border-line bg-surface px-2 py-1.5 font-mono text-xs"
          />
        )}
      </div>
      <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
        {sorted.length === 0 && <li className="px-2 py-6 text-center text-xs text-muted">Henüz oturum yok</li>}
        {sorted.map((s) => {
          const active = s.id === activeId;
          return (
            <li key={s.id}>
              <button
                onClick={() => onSelect(s.id)}
                aria-current={active ? "true" : undefined}
                className={`flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left text-sm ${active ? "bg-accent-soft text-fg" : "text-fg hover:bg-surface2"}`}
              >
                <span
                  className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${s.running ? "pulse bg-accent" : "bg-line"}`}
                  title={s.running ? "Çalışıyor" : "Boşta"}
                  aria-label={s.running ? "Çalışıyor" : "Boşta"}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{s.title || "Adsız oturum"}</span>
                  <span className="block truncate font-mono text-[11px] text-muted" title={s.project_dir}>{s.project_dir ? base(s.project_dir) : "klasör yok"}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
