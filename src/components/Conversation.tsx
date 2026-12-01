"use client";
import { useState } from "react";
import { Brain, ChevronRight, ClipboardList, FileCheck2, Play, Pencil, RotateCw, Terminal } from "lucide-react";
import Markdown from "./Markdown";
import { useStickToBottom } from "@/lib/hooks";
import type { ChatApplied, ChatMessage, SessionState } from "@/lib/types";

const clean = (t: string) => t.replace(/<<\/?PLAN>>\n?/g, "");

function Think({ text, live }: { text: string; live: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mb-2">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded-md py-0.5 text-xs text-muted hover:text-fg"
      >
        <ChevronRight size={14} className={`transition-transform ${open ? "rotate-90" : ""}`} />
        <Brain size={14} />
        <span>Düşünce{live ? "…" : ""}</span>
      </button>
      {open && <div className="mt-1 whitespace-pre-wrap border-l-2 border-line pl-3 text-[0.85rem] italic text-muted">{text}</div>}
    </div>
  );
}

function PlanCard({ plan, canAct, onStart, onEdit }: { plan: string; canAct: boolean; onStart: () => void; onEdit: () => void }) {
  return (
    <section aria-label="Plan" className="mt-3 rounded-xl border border-accent/40 bg-surface p-4 shadow-sm">
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><ClipboardList size={16} className="text-accent" /> Plan</h3>
      <Markdown text={plan} />
      <div className="mt-3 flex flex-wrap gap-2">
        <button onClick={onStart} disabled={!canAct} className="flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 text-sm font-medium text-accent-fg hover:bg-accent-hover">
          <Play size={14} /> Başlat
        </button>
        <button onClick={onEdit} className="flex items-center gap-1.5 rounded-lg border border-line px-3.5 py-1.5 text-sm hover:bg-surface2">
          <Pencil size={14} /> Düzenle
        </button>
      </div>
    </section>
  );
}

function AppliedLine({ a }: { a: ChatApplied }) {
  const t = a.tests;
  const test = !a.files.length ? (a.next ? "cevapta dosya yok" : "dosya yazılamadı")
    : !t ? "" : !t.ran ? "test yok" : t.ok ? `testler geçti (${t.passed})` : `testler başarısız (${t.passed}/${t.ran} geçti)`;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
      <FileCheck2 size={13} className={t && !t.ok ? "text-err" : "text-accent"} />
      {a.files.length > 0 && <span className="font-mono">{a.files.join(", ")}</span>}
      {test && <span className={t && !t.ok ? "text-err" : ""}>· {test}</span>}
      {a.reverted && <span className="text-warn">· gerileme geri alındı</span>}
      {a.next && <span className="flex items-center gap-1"><RotateCw size={11} /> otomatik düzeltme turu {a.turn + 1}/3</span>}
    </div>
  );
}

function Message({ m, planActive, running, onStart, onEdit }: { m: ChatMessage; planActive: boolean; running: boolean; onStart: () => void; onEdit: (t: string) => void }) {
  if (m.role === "user" && m.client === "auto") {
    return (
      <details className="text-xs text-muted">
        <summary className="cursor-pointer select-none">Otomatik geri bildirim modele verildi</summary>
        <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-surface2 p-2 font-mono">{m.text}</pre>
      </details>
    );
  }
  if (m.role === "user") {
    const cli = m.client === "cli";
    return (
      <div className="flex flex-col items-end">
        <div className="max-w-[88%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-surface2 px-4 py-2.5 text-[0.95rem] leading-relaxed">{m.text}</div>
        {cli && (
          <span className="mt-1 flex items-center gap-1 text-[11px] text-muted"><Terminal size={11} /> terminal</span>
        )}
      </div>
    );
  }
  return (
    <div>
      {m.thinking && <Think text={m.thinking} live={m.streaming && !m.text} />}
      <div className={m.streaming ? "caret" : ""}>{m.text ? <Markdown text={clean(m.text)} /> : m.streaming && !m.thinking ? <span className="text-sm text-muted">…</span> : null}</div>
      {m.applied && <AppliedLine a={m.applied} />}
      {m.error && <p role="alert" className="mt-1 text-sm text-err">Koordinatör hatası: {m.error}</p>}
      {m.plan && <PlanCard plan={m.plan} canAct={planActive && !running} onStart={onStart} onEdit={() => onEdit(m.plan!)} />}
    </div>
  );
}

export default function Conversation({
  s, running, onStartPlan, onEditPlan,
}: {
  s: SessionState;
  running: boolean;
  onStartPlan: () => void;
  onEditPlan: (t: string) => void;
}) {
  const last = s.messages[s.messages.length - 1];
  const { ref, onScroll } = useStickToBottom<HTMLDivElement>(`${s.messages.length}:${last?.text.length}:${last?.thinking.length}`);
  const lastPlanIdx = s.messages.map((m) => !!m.plan).lastIndexOf(true);
  return (
    <div ref={ref} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto" role="log" aria-live="polite" aria-label="Konuşma">
      <div className="mx-auto w-full max-w-[760px] space-y-6 px-4 py-6">
        {s.messages.length === 0 && (
          <div className="py-16 text-center">
            <h2 className="text-xl font-semibold tracking-tight">Ne geliştirelim?</h2>
            <p className="mt-2 text-sm text-muted">Fikrini yaz; koordinatör bir plan çıkarsın, sonra ajan hattını başlat.</p>
          </div>
        )}
        {s.messages.map((m, i) => (
          <Message key={m.id} m={m} planActive={i === lastPlanIdx} running={running} onStart={onStartPlan} onEdit={onEditPlan} />
        ))}
        {s.errors.length > 0 && (
          <div role="alert" className="rounded-lg border border-err/40 bg-err-soft px-3 py-2 text-sm text-err">{s.errors[s.errors.length - 1]}</div>
        )}
      </div>
    </div>
  );
}
