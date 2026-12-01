"use client";
import { useCallback, useState } from "react";
import { Activity, PanelLeft, PanelRight, Play, PowerOff, X } from "lucide-react";
import Sidebar from "./Sidebar";
import Conversation from "./Conversation";
import Composer from "./Composer";
import RunPanel from "./RunPanel";
import RunOptionsDialog from "./RunOptionsDialog";
import PermissionDialog from "./PermissionDialog";
import FolderChip from "./FolderChip";
import ThemeToggle from "./ThemeToggle";
import { useMedia } from "@/lib/hooks";
import { useEngine } from "@/lib/useEngine";
import type { RunOptions } from "@/lib/types";

const LINK_LABEL = { idle: "", connecting: "bağlanıyor…", live: "canlı", reconnecting: "yeniden bağlanıyor…" } as const;

export default function App() {
  const { status, link, sessions, activeId, active, notice, startPrompt, actions } = useEngine();
  const md = useMedia("(min-width: 768px)", true);
  const lg = useMedia("(min-width: 1024px)", true);
  const [sidebarPref, setSidebarPref] = useState<boolean | null>(null);
  const [panelClosedFor, setPanelClosedFor] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const clearDraft = useCallback(() => setDraft(null), []);

  const sidebarOpen = sidebarPref ?? md;
  const run = active?.run ?? null;
  const running = run?.status === "running";
  const desktopPanelOpen = lg && !!run && panelClosedFor !== run.id;
  const summary = sessions.find((x) => x.id === activeId);
  const title = active?.title || summary?.title || "Oturum";

  if (status === "down") {
    return (
      <div className="flex h-dvh items-center justify-center p-6">
        <div role="alert" className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 text-center shadow-sm">
          <PowerOff className="mx-auto text-muted" size={28} />
          <h1 className="mt-3 text-lg font-semibold">Motor çalışmıyor</h1>
          <p className="mt-1 text-sm text-muted">Motor çalışmıyor — CLI&apos;yı açın veya <code className="rounded bg-code px-1 font-mono">python web_server.py</code> başlatın.</p>
          {notice && <p className="mt-3 text-sm text-warn">{notice}</p>}
          <button onClick={() => void actions.startEngine()} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-fg hover:bg-accent-hover">
            <Play size={15} /> Motoru başlat
          </button>
          <p className="mt-3 text-xs text-muted">Bağlantı otomatik denenir.</p>
        </div>
      </div>
    );
  }

  const panel = <RunPanel run={run} onCancel={(id) => void actions.cancel(id)} />;

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-bg">
      {/* sidebar */}
      {sidebarOpen && !md && <div className="fixed inset-0 z-40 bg-black/40" onClick={() => setSidebarPref(false)} aria-hidden />}
      {sidebarOpen && (
        <aside className={`${md ? "relative w-64 shrink-0 border-r border-line" : "fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] border-r border-line shadow-[var(--shadow)]"}`}>
          <Sidebar
            sessions={sessions}
            activeId={activeId}
            onSelect={(id) => { actions.select(id); if (!md) setSidebarPref(false); }}
            onNew={(dir) => { void actions.newSession(dir); if (!md) setSidebarPref(false); }}
            onClose={() => setSidebarPref(false)}
          />
        </aside>
      )}

      {/* main */}
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-1 border-b border-line px-2 py-1.5">
          <button onClick={() => setSidebarPref(!sidebarOpen)} aria-label="Kenar çubuğunu aç/kapat" aria-pressed={sidebarOpen} className="rounded-md p-1.5 text-muted hover:bg-surface2 hover:text-fg"><PanelLeft size={18} /></button>
          <div className="mx-1 min-w-0 flex-1">
            <h1 className="truncate text-sm font-semibold">{title}</h1>
          </div>
          {active && active.clients.cli > 0 && <span className="hidden whitespace-nowrap rounded-full bg-surface2 px-2 py-0.5 text-[11px] text-muted sm:inline" role="status">terminal bağlı</span>}
          {active && <FolderChip dir={active.project_dir} disabled={!!running} onApply={(p, c) => actions.setFolder(p, c)} />}
          <span className={`hidden whitespace-nowrap px-1 text-[11px] sm:inline ${link === "live" ? "text-ok" : "text-muted"}`} role="status">{LINK_LABEL[link]}</span>
          <ThemeToggle />
          <button
            onClick={() => (lg ? setPanelClosedFor(desktopPanelOpen ? run?.id ?? null : null) : setSheetOpen((o) => !o))}
            aria-label="Çalışma panelini aç/kapat"
            aria-pressed={lg ? desktopPanelOpen : sheetOpen}
            className="relative rounded-md p-1.5 text-muted hover:bg-surface2 hover:text-fg"
          >
            {lg ? <PanelRight size={18} /> : <Activity size={18} />}
            {running && <span className="pulse absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-accent" />}
          </button>
        </header>

        {notice && (
          <div role="alert" className="flex items-center gap-2 border-b border-warn/40 bg-warn-soft px-4 py-1.5 text-xs text-warn">
            <span className="min-w-0 flex-1">{notice}</span>
            <button onClick={actions.dismissNotice} aria-label="Kapat"><X size={14} /></button>
          </div>
        )}

        {active ? (
          <>
            <Conversation s={active} running={!!running} onStartPlan={() => setOptionsOpen(true)} onEditPlan={(t) => setDraft(`Planı şu şekilde düzenle:\n\n${t}\n\n`)} />
            <Composer
              provider={active.provider}
              model={active.model}
              running={!!running}
              disabled={status !== "up"}
              draft={draft}
              onDraftConsumed={clearDraft}
              onSend={(t) => actions.send(t)}
            />
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center p-6 text-center">
            <div>
              <h2 className="text-lg font-semibold">{status === "checking" ? "Motora bağlanılıyor…" : "Oturum yok"}</h2>
              {status === "up" && <button onClick={() => void actions.newSession()} className="mt-3 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-fg hover:bg-accent-hover">Yeni oturum</button>}
            </div>
          </div>
        )}
      </main>

      {/* run panel: inline on desktop, bottom sheet below 1024px */}
      {desktopPanelOpen && <aside aria-label="Canlı çalışma" className="relative hidden w-[400px] shrink-0 border-l border-line bg-soft lg:block xl:w-[440px]">{panel}</aside>}
      {!lg && sheetOpen && (
        <>
          <div className="fixed inset-0 z-40 bg-black/40" onClick={() => setSheetOpen(false)} aria-hidden />
          <aside aria-label="Canlı çalışma" className="sheet-in fixed inset-x-0 bottom-0 z-50 flex h-[78dvh] flex-col rounded-t-2xl border-t border-line bg-soft shadow-[var(--shadow)]">
            <button onClick={() => setSheetOpen(false)} aria-label="Paneli kapat" className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-line" />
            <div className="min-h-0 flex-1">{panel}</div>
          </aside>
        </>
      )}

      {(optionsOpen || (startPrompt && !running)) && (
        <RunOptionsDialog
          onCancel={() => { setOptionsOpen(false); actions.ackStart(); }}
          onStart={(o: RunOptions) => { setOptionsOpen(false); actions.ackStart(); setSheetOpen(true); setPanelClosedFor(null); void actions.startRun(o); }}
        />
      )}
      {active && <PermissionDialog perms={active.permissions} projectDir={active.project_dir} onAnswer={(id, c) => void actions.answer(id, c)} />}
    </div>
  );
}
