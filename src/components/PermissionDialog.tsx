"use client";
import { useEffect, useState } from "react";
import { ShieldAlert, Terminal } from "lucide-react";
import { useNow } from "@/lib/hooks";
import { isOutsideProject } from "@/lib/reducer";
import type { PermissionState } from "@/lib/types";

export default function PermissionDialog({ perms, projectDir, onAnswer }: { perms: PermissionState[]; projectDir: string; onAnswer: (id: string, choice: string) => void }) {
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const hasResolved = perms.some((p) => p.status === "resolved" && !dismissed.has(p.id));
  const now = useNow(hasResolved, 500);
  // A resolved request lingers briefly ("CLI'dan yanıtlandı"); replayed history is older and stays hidden.
  const cur =
    perms.find((p) => p.status === "pending" && !dismissed.has(p.id)) ??
    perms.find((p) => p.status === "resolved" && !dismissed.has(p.id) && p.by !== "web" && p.resolvedAt != null && now - p.resolvedAt < 2500);

  const pendingCount = perms.filter((p) => p.status === "pending").length;
  const resolved = cur?.status === "resolved";
  const outside = cur ? isOutsideProject(cur, projectDir) : false;

  const answer = (choice: string) => {
    if (!cur || resolved) return;
    setDismissed((d) => new Set(d).add(cur.id));
    onAnswer(cur.id, choice);
  };

  useEffect(() => {
    if (!cur || resolved) return;
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "Enter" && cur.options.some((o) => o.choice === cur.default)) { e.preventDefault(); setDismissed((d) => new Set(d).add(cur.id)); onAnswer(cur.id, cur.default); return; }
      if (cur.options.some((o) => o.choice === e.key)) { e.preventDefault(); setDismissed((d) => new Set(d).add(cur.id)); onAnswer(cur.id, e.key); }
    };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [cur, resolved, onAnswer]);

  if (!cur) return null;
  const deny = (o: { choice: string }) => o.choice === "7";

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex justify-center p-3 sm:bottom-4">
      <div
        role="alertdialog"
        aria-label="İzin isteği"
        aria-live="assertive"
        className={`sheet-in pointer-events-auto w-full max-w-lg rounded-2xl border-2 bg-surface p-4 shadow-[var(--shadow)] ${resolved ? "border-line" : outside ? "border-err" : "border-warn"}`}
      >
        <div className="flex items-start gap-3">
          <ShieldAlert size={20} className={`mt-0.5 shrink-0 ${outside ? "text-err" : "text-warn"}`} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">{cur.agent ? `${cur.agent} izin istiyor` : "İzin isteği"}{cur.internal && <span className="ml-2 rounded bg-surface2 px-1.5 py-0.5 text-[10px] font-normal text-muted">dahili</span>}</h2>
              {pendingCount > 1 && !resolved && <span className="text-xs text-muted">+{pendingCount - 1} bekliyor</span>}
            </div>
            <p className="mt-1 text-xs text-muted">{cur.action}</p>
            <code className="mt-1 block max-h-24 overflow-auto whitespace-pre-wrap rounded-md bg-code px-2 py-1.5 font-mono text-xs">{cur.resource}</code>
            {outside && !resolved && <p className="mt-1.5 text-xs font-medium text-err">Proje klasörü dışında bir kaynak.</p>}
            {resolved ? (
              <p className="mt-3 flex items-center gap-1.5 text-sm text-muted">
                <Terminal size={14} /> {cur.by === "cli" ? "CLI'dan yanıtlandı" : cur.by === "timeout" ? "Zaman aşımı — reddedildi" : `Yanıtlandı (${cur.by || "başka istemci"})`}
                {cur.choice ? ` · seçenek ${cur.choice}` : ""}
              </p>
            ) : (
              <div className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {cur.options.map((o) => {
                  const primary = o.choice === cur.default;
                  return (
                    <button
                      key={o.choice}
                      onClick={() => answer(o.choice)}
                      className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-sm ${primary ? (deny(o) ? "border-err bg-err text-bg hover:opacity-90" : "border-accent bg-accent text-accent-fg hover:bg-accent-hover") : "border-line hover:bg-surface2"}`}
                    >
                      <kbd className={`rounded px-1.5 font-mono text-xs ${primary ? "bg-black/20" : "bg-surface2 text-muted"}`}>{o.choice}</kbd>
                      <span className="min-w-0 flex-1">{o.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
