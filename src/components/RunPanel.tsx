"use client";
import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Circle, FileText, Loader2, Square, XCircle } from "lucide-react";
import DiffViewer from "./DiffViewer";
import { fmtDuration, useNow, useStickToBottom } from "@/lib/hooks";
import { tokenRate } from "@/lib/reducer";
import type { AgentState, Budget, FileEntry, LogEntry, Progress, RunState, TestResult } from "@/lib/types";

type Tab = "agents" | "files" | "tests" | "log";

function Bar({ label, value, max, unit, warnAt = 0.8 }: { label: string; value: number; max: number; unit?: string; warnAt?: number }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const hot = max > 0 && value / max >= warnAt;
  return (
    <div>
      <div className="flex justify-between text-[11px] text-muted"><span>{label}</span><span className="font-mono">{Number.isInteger(value) ? value : value.toFixed(1)}/{max}{unit}</span></div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface2" role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemax={max}>
        <div className={`h-full rounded-full ${hot ? "bg-warn" : "bg-accent"}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

const ACTION_TR: Record<string, string> = { strategy: "strateji değişti", stop: "durduruldu" };

function Meters({ progress, budget }: { progress: Progress | null; budget: Budget | null }) {
  if (!progress && !budget) return null;
  return (
    <div className="space-y-2.5 border-b border-line px-4 py-3">
      {progress && (
        <div>
          <Bar label={`Tur ${progress.turn}/${progress.max_turns}${progress.action && progress.action !== "continue" ? ` · ${ACTION_TR[progress.action] ?? progress.action}` : ""}`} value={progress.turn} max={progress.max_turns} />
          <div className="mt-1 flex justify-between text-[11px] text-muted">
            <span>{progress.total ? `Testler: ${progress.passed}/${progress.total}` : "test yok"}</span>
            <span className={progress.no_progress >= 2 ? "font-medium text-warn" : ""}>ilerleme yok: {progress.no_progress}</span>
          </div>
        </div>
      )}
      {budget && <Bar label="LLM çağrısı" value={budget.llm_calls} max={budget.max_llm_calls} />}
      {budget && <Bar label="Süre" value={budget.minutes} max={budget.max_minutes} unit=" dk" />}
    </div>
  );
}

function StatusIcon({ s }: { s: AgentState["status"] }) {
  if (s === "running") return <Loader2 size={16} className="animate-spin text-accent motion-reduce:animate-none" aria-label="çalışıyor" />;
  if (s === "ok") return <CheckCircle2 size={16} className="text-ok" aria-label="tamam" />;
  if (s === "error") return <XCircle size={16} className="text-err" aria-label="hata" />;
  if (s === "partial") return <AlertTriangle size={16} className="text-warn" aria-label="kısmi" />;
  return <Circle size={16} className="text-line" aria-label="bekliyor" />;
}

function Timeline({ run, now }: { run: RunState; now: number }) {
  const { ref, onScroll } = useStickToBottom<HTMLPreElement>(run.output.length);
  return (
    <div className="px-4 py-3">
      <ol className="space-y-0.5">
        {run.agents.map((a) => {
          const dur = a.status === "running" && a.startedAt ? (now - a.startedAt) / 1000 : a.seconds;
          const rate = tokenRate(a, now);
          return (
            <li key={a.id} aria-current={a.status === "running" ? "step" : undefined} className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 ${a.status === "running" ? "bg-accent-soft" : ""}`}>
              <StatusIcon s={a.status} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{a.role}</span>
                {a.model && <span className="block truncate font-mono text-[10px] text-muted">{a.model}</span>}
              </span>
              {a.status === "running" && rate > 0 && <span className="font-mono text-[11px] text-accent">{rate.toFixed(0)} tok/s</span>}
              {a.tokens != null && a.status !== "running" && <span className="font-mono text-[11px] text-muted">{a.tokens} tok</span>}
              <span className="w-12 text-right font-mono text-[11px] text-muted">{a.status === "pending" ? "" : fmtDuration(dur)}</span>
            </li>
          );
        })}
        {run.agents.length === 0 && <li className="text-sm text-muted">Ajan listesi bekleniyor…</li>}
      </ol>
      <h3 className="mb-1 mt-4 text-[11px] font-medium uppercase tracking-wide text-muted">
        Canlı çıktı{run.currentAgent ? ` · ${run.agents.find((a) => a.id === run.currentAgent)?.role ?? run.currentAgent}` : ""}
      </h3>
      <pre ref={ref} onScroll={onScroll} tabIndex={0} aria-label="Ajan çıktısı" className="h-52 overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-code p-3 font-mono text-xs leading-relaxed">
        {run.output || <span className="text-muted">Henüz çıktı yok</span>}
      </pre>
      {run.summary && <p className="mt-3 rounded-lg bg-surface2 p-3 text-sm">{run.summary}</p>}
    </div>
  );
}

function Files({ run, onOpen }: { run: RunState; onOpen: (f: FileEntry) => void }) {
  return (
    <div className="px-4 py-3">
      {run.files.length === 0 && <p className="text-sm text-muted">Henüz dosya yazılmadı.</p>}
      <ul className="space-y-1">
        {run.files.map((f) => (
          <li key={f.path}>
            <button onClick={() => onOpen(f)} className="flex w-full items-center gap-2 rounded-lg border border-line px-2.5 py-2 text-left hover:bg-surface2">
              <FileText size={15} className="shrink-0 text-muted" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-xs">{f.path}</span>
                <span className="block text-[10px] text-muted">{f.op} · {f.agent}</span>
              </span>
              <span className="font-mono text-xs text-ok">+{f.added}</span>
              <span className="font-mono text-xs text-err">−{f.removed}</span>
            </button>
          </li>
        ))}
      </ul>
      {run.rejected.length > 0 && (
        <>
          <h3 className="mb-1 mt-4 text-[11px] font-medium uppercase tracking-wide text-muted">Reddedilen yazımlar</h3>
          <ul className="space-y-1">
            {run.rejected.map((r, i) => (
              <li key={i} className="rounded-lg border border-warn/40 bg-warn-soft px-2.5 py-1.5 text-xs">
                <span className="font-mono">{r.path}</span> <span className="font-medium text-warn">{r.reason}</span>
                {r.detail && <span className="block text-muted">{r.detail}</span>}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Tests({ tests }: { tests: TestResult[] }) {
  if (!tests.length) return <p className="px-4 py-3 text-sm text-muted">Henüz test sonucu yok.</p>;
  const t = tests[tests.length - 1];
  const failures = t.summary.split("\n").filter((l) => /FAIL|Error|assert/i.test(l)).slice(0, 5);
  return (
    <div className="space-y-3 px-4 py-3">
      <section className={`rounded-xl border p-3 ${t.no_tests ? "border-line" : t.ok ? "border-ok/40 bg-ok-soft" : "border-err/40 bg-err-soft"}`} aria-label="Son test sonucu">
        <div className={`flex items-center gap-2 text-sm font-semibold ${t.no_tests ? "text-muted" : ""}`}>{t.no_tests ? null : t.ok ? <CheckCircle2 size={16} className="text-ok" /> : <XCircle size={16} className="text-err" />}{t.no_tests ? "Test yok" : t.ok ? "Testler geçti" : "Testler başarısız"}</div>
        <dl className="mt-2 grid grid-cols-3 gap-2 text-center">
          {([["Geçti", t.passed, "text-ok"], ["Kaldı", t.failed, "text-err"], ["Hata", t.errors, "text-warn"]] as const).map(([k, v, c]) => (
            <div key={k} className="rounded-lg bg-surface/70 py-1.5"><dd className={`font-mono text-lg font-semibold ${c}`}>{v}</dd><dt className="text-[11px] text-muted">{k}</dt></div>
          ))}
        </dl>
        {t.file && <p className="mt-2 truncate font-mono text-[11px] text-muted">{t.file}{t.error_type ? ` · ${t.error_type}` : ""}</p>}
        {!t.ok && failures.length > 0 && (
          <ul className="mt-2 space-y-1">{failures.map((l, i) => <li key={i} className="break-all font-mono text-[11px] leading-snug">{l}</li>)}</ul>
        )}
      </section>
      {t.summary && (
        <details className="rounded-lg border border-line">
          <summary className="cursor-pointer px-3 py-1.5 text-xs text-muted">Tam özet</summary>
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap border-t border-line p-3 font-mono text-[11px]">{t.summary}</pre>
        </details>
      )}
      {tests.length > 1 && (
        <p className="text-xs text-muted">Geçmiş: {tests.map((x, i) => <span key={i} className={`mr-1 font-mono ${x.ok ? "text-ok" : "text-err"}`}>{x.passed}/{x.passed + x.failed + x.errors}</span>)}</p>
      )}
    </div>
  );
}

function Logs({ logs }: { logs: LogEntry[] }) {
  const [filter, setFilter] = useState("");
  const [level, setLevel] = useState("all");
  const shown = useMemo(() => logs.filter((l) => (level === "all" || l.level.toLowerCase().startsWith(level)) && (!filter || l.text.toLowerCase().includes(filter.toLowerCase()))), [logs, filter, level]);
  const { ref, onScroll } = useStickToBottom<HTMLDivElement>(shown.length);
  const color = (lv: string) => (/err/i.test(lv) ? "text-err" : /warn/i.test(lv) ? "text-warn" : "text-muted");
  return (
    <div className="flex h-full min-h-0 flex-col px-4 py-3">
      <div className="mb-2 flex gap-2">
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filtrele…" aria-label="Log filtrele" className="min-w-0 flex-1 rounded-md border border-line bg-bg px-2 py-1 text-xs" />
        <select value={level} onChange={(e) => setLevel(e.target.value)} aria-label="Seviye" className="rounded-md border border-line bg-bg px-1.5 py-1 text-xs">
          <option value="all">hepsi</option><option value="info">info</option><option value="warn">warn</option><option value="err">error</option>
        </select>
      </div>
      <div ref={ref} onScroll={onScroll} tabIndex={0} aria-label="Log satırları" className="min-h-0 flex-1 overflow-auto rounded-lg border border-line bg-code p-2 font-mono text-[11px] leading-relaxed">
        {shown.length === 0 && <span className="text-muted">Log yok</span>}
        {shown.map((l) => (
          <div key={l.seq} className="whitespace-pre-wrap break-all"><span className={`mr-2 uppercase ${color(l.level)}`}>{l.level.slice(0, 4)}</span>{l.text}</div>
        ))}
      </div>
    </div>
  );
}

const STATUS_TR: Record<RunState["status"], string> = { running: "Çalışıyor", success: "Başarılı", partial: "Kısmi", failed: "Başarısız", cancelled: "İptal edildi" };

export default function RunPanel({ run, onCancel }: { run: RunState | null; onCancel: (id: string) => void }) {
  const [tab, setTab] = useState<Tab>("agents");
  const [diff, setDiff] = useState<string | null>(null);
  const running = run?.status === "running";
  const now = useNow(!!running, 500);

  if (!run) {
    return <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted">Henüz çalışma yok.<br />Plan onaylandığında canlı akış burada görünür.</div>;
  }
  const diffFile = diff ? run.files.find((f) => f.path === diff) ?? null : null;
  const tabs: [Tab, string, number?][] = [["agents", "Ajanlar"], ["files", "Dosyalar", run.files.length], ["tests", "Test", run.tests.length || undefined], ["log", "Log", run.logs.length || undefined]];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        <span className={`h-2 w-2 rounded-full ${running ? "pulse bg-accent" : run.status === "success" ? "bg-ok" : run.status === "cancelled" ? "bg-muted" : "bg-err"}`} />
        <span className="flex-1 text-sm font-semibold">{STATUS_TR[run.status]}</span>
        {running && (
          <button onClick={() => onCancel(run.id)} className="flex items-center gap-1.5 rounded-lg border border-err/50 px-2.5 py-1 text-xs font-medium text-err hover:bg-err-soft">
            <Square size={12} fill="currentColor" /> İptal
          </button>
        )}
      </header>
      <Meters progress={run.progress} budget={run.budget} />
      <div role="tablist" aria-label="Çalışma sekmeleri" className="flex border-b border-line px-2">
        {tabs.map(([k, label, count]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`border-b-2 px-3 py-2 text-xs font-medium ${tab === k ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg"}`}>
            {label}{count ? <span className="ml-1 font-mono text-[10px] text-muted">{count}</span> : null}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="relative min-h-0 flex-1 overflow-y-auto">
        {tab === "agents" && <Timeline run={run} now={now} />}
        {tab === "files" && <Files run={run} onOpen={(f) => setDiff(f.path)} />}
        {tab === "tests" && <Tests tests={run.tests} />}
        {tab === "log" && <div className="absolute inset-0"><Logs logs={run.logs} /></div>}
      </div>
      {diffFile && <DiffViewer file={diffFile} onClose={() => setDiff(null)} />}
    </div>
  );
}
