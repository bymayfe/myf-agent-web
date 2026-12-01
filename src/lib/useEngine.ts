"use client";
// Engine client: polls session list, holds one EventSource for the active session, folds events into state.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { api, ApiError, EngineDownError, startEngine } from "./api";
import { emptySession, reduceAll } from "./reducer";
import type { EngineEvent, RunOptions, SessionState, SessionSummary } from "./types";

const EVENT_TYPES = [
  "session", "clients", "chat.user", "chat.token", "chat.done", "run.started", "agent.started", "agent.token",
  "agent.done", "file.written", "file.rejected", "test.result", "progress", "budget",
  "permission.request", "permission.resolved", "log", "run.finished", "error",
];

type Action = { type: "events"; session: string; events: EngineEvent[] } | { type: "reset"; session: string };
type StateMap = Record<string, SessionState>;

function reducer(map: StateMap, a: Action): StateMap {
  const cur = map[a.session] ?? emptySession(a.session);
  if (a.type === "reset") return { ...map, [a.session]: emptySession(a.session) };
  return { ...map, [a.session]: reduceAll(cur, a.events) };
}

export type EngineStatus = "checking" | "up" | "down";
export type LinkStatus = "idle" | "connecting" | "live" | "reconnecting";

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStored(key: string, v: string) {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* ignore */
  }
}

export function useEngine() {
  const [status, setStatus] = useState<EngineStatus>("checking");
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [link, setLink] = useState<LinkStatus>("idle");
  const [states, dispatch] = useReducer(reducer, {} as StateMap);
  const [notice, setNotice] = useState<string | null>(null);
  // coordinator approved a plan for a message THIS client sent: the UI should offer the run options
  const [startPrompt, setStartPrompt] = useState(false);
  const lastUserClient = useRef<string>("");
  const statesRef = useRef<StateMap>(states);
  useEffect(() => {
    statesRef.current = states;
  }, [states]);

  const refreshSessions = useCallback(async () => {
    try {
      const list = await api.sessions();
      setSessions(list);
      setStatus("up");
      return list;
    } catch (e) {
      if (e instanceof EngineDownError) setStatus("down");
      return null;
    }
  }, []);

  // poll session list (faster when down so recovery is quick)
  useEffect(() => {
    let stop = false;
    let t: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const list = await refreshSessions();
      if (stop) return;
      if (list) {
        setActiveId((cur) => {
          if (cur && list.some((s) => s.id === cur)) return cur;
          // start on the engine's active session (ENGINE_PROTOCOL.md), else the stored/most recent one
          const eng = list.find((s) => s.active);
          if (eng) return eng.id;
          const saved = readStored("myf.active");
          if (saved && list.some((s) => s.id === saved)) return saved;
          return list[0]?.id ?? null;
        });
      }
      t = setTimeout(tick, list ? 4000 : 2000);
    };
    tick();
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [refreshSessions]);

  useEffect(() => {
    if (activeId) writeStored("myf.active", activeId);
  }, [activeId]);

  // one EventSource per active session, manual reconnect with `since`
  useEffect(() => {
    if (!activeId || status !== "up") return;
    const session = activeId;
    let es: EventSource | null = null;
    let closed = false;
    let retry = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let queue: EngineEvent[] = [];
    let flushTimer: ReturnType<typeof setTimeout> | undefined;

    const flush = () => {
      flushTimer = undefined;
      if (!queue.length) return;
      const events = queue;
      queue = [];
      dispatch({ type: "events", session, events });
    };

    const open = () => {
      if (closed) return;
      const since = statesRef.current[session]?.lastSeq ?? 0;
      setLink(retry ? "reconnecting" : "connecting");
      es = new EventSource(`/api/engine/events?session=${encodeURIComponent(session)}&since=${since}&client=web`);
      es.onopen = () => {
        retry = 0;
        setLink("live");
      };
      const onMsg = (name: string) => (m: MessageEvent) => {
        try {
          const data = JSON.parse(m.data) as Record<string, unknown>;
          const seq = typeof data.seq === "number" ? data.seq : 0; // snapshot events (session/clients) carry no seq
          if (name === "chat.user") lastUserClient.current = String(data.client ?? "");
          if (name === "chat.done" && data.start_pipeline === true && lastUserClient.current === "web" && seq > 0 && Date.now() - Date.parse(String(data.ts)) < 15000) setStartPrompt(true);
          queue.push({ ...data, type: name, seq, session } as EngineEvent);
          if (!flushTimer) flushTimer = setTimeout(flush, 50);
        } catch {
          /* ignore malformed */
        }
      };
      for (const t of EVENT_TYPES) es.addEventListener(t, onMsg(t));
      es.onerror = () => {
        es?.close();
        es = null;
        if (closed) return;
        setLink("reconnecting");
        retry += 1;
        timer = setTimeout(open, Math.min(8000, 500 * 2 ** Math.min(retry, 4)));
      };
    };
    open();
    return () => {
      closed = true;
      es?.close();
      clearTimeout(timer);
      clearTimeout(flushTimer);
      flush();
      setLink("idle");
    };
  }, [activeId, status]);

  const active: SessionState | null = activeId ? (states[activeId] ?? emptySession(activeId)) : null;

  const guard = useCallback(async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      setNotice(null);
      return true;
    } catch (e) {
      setNotice(e instanceof ApiError && e.status === 409 ? "Başka bir çalışma sürüyor" : e instanceof Error ? e.message : String(e));
      if (e instanceof EngineDownError) setStatus("down");
      return false;
    }
  }, []);

  const actions = useMemo(
    () => ({
      select: (id: string) => {
        setActiveId(id);
        void api.activate(id).catch(() => undefined);
      },
      newSession: async (project_dir?: string) =>
        guard(async () => {
          const r = await api.createSession(project_dir ? { project_dir } : {});
          const id = String((r as { id?: unknown; session?: { id?: unknown } }).id ?? (r as { session?: { id?: unknown } }).session?.id ?? "");
          await refreshSessions();
          if (id) setActiveId(id);
        }),
      send: (text: string) => (activeId ? guard(() => api.message(activeId, text)) : Promise.resolve(false)),
      startRun: (options: RunOptions, brief?: string) => (activeId ? guard(() => api.startRun(activeId, options, brief)) : Promise.resolve(false)),
      cancel: (run: string) => guard(() => api.cancelRun(run)),
      answer: (id: string, choice: string) => guard(() => api.answer(id, choice)),
      setFolder: (path: string, create: boolean) => (activeId ? guard(async () => { await api.setFolder(activeId, path, create); await refreshSessions(); }) : Promise.resolve(false)),
      startEngine: async () => {
        setNotice("Motor başlatılıyor…");
        const r = await startEngine();
        setNotice(r.ok ? null : r.message || "Motor başlatılamadı");
        await refreshSessions();
      },
      dismissNotice: () => setNotice(null),
      ackStart: () => setStartPrompt(false),
    }),
    [activeId, guard, refreshSessions],
  );

  return { status, link, sessions, activeId, active, notice, startPrompt, actions };
}
