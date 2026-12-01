// Pure event-sourced reducer: SessionState = fold(events). No imports besides types.
import type {
  AgentState,
  ChatMessage,
  EngineEvent,
  PermissionOption,
  PermissionState,
  RunState,
  SessionState,
} from "./types";

const OUTPUT_CAP = 24_000;
const LOG_CAP = 1500;

export function emptySession(id: string): SessionState {
  return {
    id,
    title: "",
    project_dir: "",
    mode: "",
    provider: "",
    model: "",
    lastSeq: 0,
    messages: [],
    run: null,
    permissions: [],
    clients: { cli: 0, web: 0 },
    errors: [],
  };
}

const str = (v: unknown, d = ""): string => (typeof v === "string" ? v : v == null ? d : String(v));
const num = (v: unknown, d = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
const ms = (ts: string): number => {
  const t = Date.parse(ts);
  return Number.isFinite(t) ? t : Date.now();
};

// Fallback only: the engine sends labels in permission.request options (ENGINE_PROTOCOL.md).
const DEFAULT_LABELS: Record<string, string> = {
  "1": "Bir kez izin ver",
  "2": "Bu dosyaya hep izin ver",
  "3": "Bu klasöre hep izin ver",
  "4": "Projede bu işleme hep izin ver",
  "5": "Proje içinde tam yetki",
  "6": "Her yerde tam yetki (tehlikeli)",
  "7": "Reddet",
};

export function normalizeOptions(raw: unknown): PermissionOption[] {
  const out: PermissionOption[] = [];
  if (Array.isArray(raw)) {
    raw.forEach((o, i) => {
      if (typeof o === "string") {
        const m = o.match(/^\s*(\d)\s*[).:-]?\s*([\s\S]*)$/);
        out.push(m ? { choice: m[1], label: m[2] || DEFAULT_LABELS[m[1]] || m[1] } : { choice: String(i + 1), label: o });
      } else if (o && typeof o === "object") {
        const r = o as Record<string, unknown>;
        const choice = str(r.choice ?? r.id ?? r.key ?? r.value ?? i + 1);
        out.push({ choice, label: str(r.label ?? r.text ?? r.name ?? r.description, DEFAULT_LABELS[choice] ?? choice) });
      } else if (typeof o === "number") {
        out.push({ choice: String(o), label: DEFAULT_LABELS[String(o)] ?? String(o) });
      }
    });
  }
  if (!out.length) for (const k of Object.keys(DEFAULT_LABELS)) out.push({ choice: k, label: DEFAULT_LABELS[k] });
  return out;
}

function lastStreaming(msgs: ChatMessage[]): number {
  for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].role === "assistant" && msgs[i].streaming) return i;
  return -1;
}

function patchAgent(run: RunState, id: string, fn: (a: AgentState) => AgentState): RunState {
  let found = false;
  const agents = run.agents.map((a) => {
    if (a.id === id) {
      found = true;
      return fn(a);
    }
    return a;
  });
  if (!found) agents.push(fn({ id, role: id, name: id, status: "pending", chars: 0, files: [] }));
  return { ...run, agents };
}

function newRun(id: string, startedAt: number): RunState {
  return {
    id,
    brief: "",
    options: {},
    status: "running",
    agents: [],
    currentAgent: null,
    output: "",
    files: [],
    rejected: [],
    tests: [],
    progress: null,
    budget: null,
    logs: [],
    startedAt,
  };
}

export function reduce(state: SessionState, ev: EngineEvent): SessionState {
  if (typeof ev.seq === "number" && ev.seq > 0 && ev.seq <= state.lastSeq) return state; // replay dedupe
  const s: SessionState = { ...state, lastSeq: Math.max(state.lastSeq, num(ev.seq)) };
  const d = ev as Record<string, unknown>;

  switch (ev.type) {
    case "session":
      return {
        ...s,
        project_dir: str(d.project_dir, s.project_dir),
        title: str(d.title, s.title),
        mode: str(d.mode, s.mode),
        provider: str(d.provider, s.provider),
        model: str(d.model, s.model),
      };

    case "clients":
      return { ...s, clients: { cli: num(d.cli), web: num(d.web) } };

    case "chat.user": {
      const m: ChatMessage = {
        id: `u${ev.seq}`,
        role: "user",
        text: str(d.text),
        thinking: "",
        client: str(d.client, "web"),
        streaming: false,
        ts: ev.ts,
      };
      return { ...s, messages: [...s.messages, m] };
    }

    case "chat.token": {
      const role = str(d.role, "assistant");
      const text = str(d.text);
      const msgs = s.messages.slice();
      let i = lastStreaming(msgs);
      if (i < 0) {
        msgs.push({ id: `a${ev.seq}`, role: "assistant", text: "", thinking: "", streaming: true, ts: ev.ts });
        i = msgs.length - 1;
      }
      const m = { ...msgs[i] };
      if (role === "thinking") m.thinking += text;
      else m.text += text;
      msgs[i] = m;
      return { ...s, messages: msgs };
    }

    case "chat.done": {
      const msgs = s.messages.slice();
      let i = lastStreaming(msgs);
      if (i < 0) {
        msgs.push({ id: `a${ev.seq}`, role: "assistant", text: "", thinking: "", streaming: true, ts: ev.ts });
        i = msgs.length - 1;
      }
      const plan = typeof d.plan === "string" && d.plan.trim() ? d.plan : undefined;
      const error = typeof d.error === "string" && d.error ? d.error : undefined;
      msgs[i] = { ...msgs[i], text: str(d.text, msgs[i].text), plan, startPipeline: d.start_pipeline === true, error, streaming: false };
      return { ...s, messages: msgs };
    }

    case "chat.applied": {
      const msgs = s.messages.slice();
      let i = msgs.length - 1;
      while (i >= 0 && msgs[i].role !== "assistant") i--;
      if (i < 0) return s;
      const t = d.tests as Record<string, unknown> | null | undefined;
      msgs[i] = {
        ...msgs[i],
        applied: {
          files: Array.isArray(d.files) ? d.files.map((f) => str(f)) : [],
          tests: t ? { ok: !!t.ok, ran: num(t.ran), passed: num(t.passed) } : null,
          next: d.next === true,
          turn: num(d.turn),
        },
      };
      return { ...s, messages: msgs };
    }

    case "run.started": {
      const run = newRun(str(d.run, ev.run ?? ""), ms(ev.ts));
      run.brief = str(d.brief);
      run.options = (d.options as RunState["options"]) ?? {};
      const agents = Array.isArray(d.agents) ? (d.agents as Record<string, unknown>[]) : [];
      run.agents = agents.map((a) => ({
        id: str(a.id),
        role: str(a.role),
        name: str(a.name, str(a.role)),
        model: a.model ? str(a.model) : undefined,
        status: "pending" as const,
        chars: 0,
        files: [],
      }));
      return { ...s, run, permissions: s.permissions.filter((p) => p.status === "pending") };
    }

    case "agent.started": {
      if (!s.run) return s;
      const id = str(d.agent);
      let run = patchAgent(s.run, id, (a) => ({
        ...a,
        role: str(d.role, a.role),
        name: str(d.name, a.name),
        model: d.model ? str(d.model) : a.model,
        step: num(d.step) || a.step,
        total: num(d.total) || a.total,
        status: "running",
        startedAt: ms(ev.ts),
        chars: 0,
        firstTokenAt: undefined,
        lastTokenAt: undefined,
      }));
      run = { ...run, currentAgent: id, output: "" };
      return { ...s, run };
    }

    case "agent.token": {
      if (!s.run) return s;
      const id = str(d.agent);
      const text = str(d.text);
      const t = ms(ev.ts);
      let run = patchAgent(s.run, id, (a) => ({
        ...a,
        chars: a.chars + text.length,
        firstTokenAt: a.firstTokenAt ?? t,
        lastTokenAt: t,
      }));
      let output = run.currentAgent === id ? run.output + text : text;
      if (output.length > OUTPUT_CAP) output = output.slice(output.length - OUTPUT_CAP);
      run = { ...run, currentAgent: id, output };
      return { ...s, run };
    }

    case "agent.done": {
      if (!s.run) return s;
      const id = str(d.agent);
      const status = (["ok", "error", "partial"].includes(str(d.status)) ? str(d.status) : "ok") as AgentState["status"];
      const run = patchAgent(s.run, id, (a) => ({
        ...a,
        status,
        seconds: typeof d.seconds === "number" ? d.seconds : a.startedAt ? (ms(ev.ts) - a.startedAt) / 1000 : undefined,
        tokens: typeof d.tokens === "number" ? d.tokens : a.tokens,
        files: Array.isArray(d.files) ? (d.files as unknown[]).map(String) : a.files,
        startedAt: a.startedAt,
      }));
      return { ...s, run };
    }

    case "file.written": {
      if (!s.run) return s;
      const path = str(d.path);
      const prev = s.run.files.find((f) => f.path === path);
      const entry = {
        path,
        agent: str(d.agent),
        op: str(d.op),
        added: num(d.added) + (prev && d.op !== "create" && d.op !== "full" ? prev.added : 0),
        removed: num(d.removed) + (prev && d.op !== "create" && d.op !== "full" ? prev.removed : 0),
        diff: prev && d.op === "patch" ? prev.diff + (prev.diff.endsWith("\n") ? "" : "\n") + str(d.diff) : str(d.diff),
        writes: (prev?.writes ?? 0) + 1,
      };
      const files = prev ? s.run.files.map((f) => (f.path === path ? entry : f)) : [...s.run.files, entry];
      return { ...s, run: { ...s.run, files } };
    }

    case "file.rejected": {
      if (!s.run) return s;
      const r = { path: str(d.path), agent: str(d.agent), reason: str(d.reason), detail: str(d.detail) };
      return { ...s, run: { ...s.run, rejected: [...s.run.rejected, r] } };
    }

    case "test.result": {
      if (!s.run) return s;
      const t = {
        ok: !!d.ok,
        passed: num(d.passed),
        failed: num(d.failed),
        errors: num(d.errors),
        error_type: str(d.error_type),
        file: str(d.file),
        summary: str(d.summary),
        // Hiç test yok: engine bayrağı ya da toplam 0 (başarılı sayılmaz, nötr gösterilir)
        no_tests: !!d.ok && (!!d.no_tests || num(d.passed) + num(d.failed) + num(d.errors) === 0),
        ts: ev.ts,
      };
      return { ...s, run: { ...s.run, tests: [...s.run.tests, t] } };
    }

    case "progress": {
      if (!s.run) return s;
      return {
        ...s,
        run: {
          ...s.run,
          progress: {
            turn: num(d.turn),
            max_turns: num(d.max_turns),
            no_progress: num(d.no_progress),
            passed: num(d.passed),
            total: num(d.total),
            action: str(d.action),
          },
        },
      };
    }

    case "budget": {
      if (!s.run) return s;
      return {
        ...s,
        run: {
          ...s.run,
          budget: {
            llm_calls: num(d.llm_calls),
            max_llm_calls: num(d.max_llm_calls),
            minutes: num(d.minutes),
            max_minutes: num(d.max_minutes),
          },
        },
      };
    }

    case "log": {
      if (!s.run) return s;
      const logs = [...s.run.logs, { seq: ev.seq, level: str(d.level, "info"), text: str(d.text), ts: ev.ts }];
      return { ...s, run: { ...s.run, logs: logs.length > LOG_CAP ? logs.slice(-LOG_CAP) : logs } };
    }

    case "permission.request": {
      const id = str(d.id);
      if (s.permissions.some((p) => p.id === id)) return s;
      const p: PermissionState = {
        id,
        action: str(d.action),
        resource: str(d.resource),
        agent: str(d.agent),
        internal: !!d.internal,
        default: str(d.default, d.internal ? "1" : "7"),
        options: normalizeOptions(d.options),
        rawOptions: Array.isArray(d.options) ? d.options : [],
        status: "pending",
      };
      return { ...s, permissions: [...s.permissions, p] };
    }

    case "permission.resolved": {
      const id = str(d.id);
      return {
        ...s,
        permissions: s.permissions.map((p) =>
          p.id === id ? { ...p, status: "resolved", choice: str(d.choice), by: str(d.by), resolvedAt: ms(ev.ts) } : p,
        ),
      };
    }

    case "run.finished": {
      const status = (["success", "partial", "failed", "cancelled"].includes(str(d.status)) ? str(d.status) : "failed") as RunState["status"];
      const permissions = s.permissions.filter((p) => p.status !== "pending");
      const base = s.run ?? newRun(str(d.run, ev.run ?? ""), ms(ev.ts));
      const agents = base.agents.map((a) => (a.status === "running" ? { ...a, status: (status === "success" ? "ok" : "partial") as AgentState["status"] } : a));
      return { ...s, permissions, run: { ...base, agents, status, summary: str(d.summary), currentAgent: null } };
    }

    case "error":
      return { ...s, errors: [...s.errors.slice(-19), str(d.message, "Bilinmeyen hata")] };

    default:
      return s;
  }
}

export function reduceAll(state: SessionState, events: EngineEvent[]): SessionState {
  let st = state;
  for (const e of events) st = reduce(st, e);
  return st;
}

/** Heuristic: does a permission target a path outside the project dir? */
export function isOutsideProject(p: { action: string; resource: string }, projectDir: string): boolean {
  if (/outside|dışı|disari|external/i.test(p.action)) return true;
  const r = p.resource.trim();
  if (!projectDir || !/^([/~]|[A-Za-z]:[\\/])/.test(r)) return false;
  const norm = (x: string) => x.replace(/\\/g, "/").replace(/\/+$/, "");
  const a = norm(r);
  const b = norm(projectDir);
  return !(a === b || a.startsWith(b + "/"));
}

/** Estimated tokens/sec for an agent (chars/4), live when `now` is given. */
export function tokenRate(a: AgentState, now: number): number {
  if (a.firstTokenAt == null) return 0;
  const end = a.status === "running" ? Math.max(now, a.lastTokenAt ?? now) : a.lastTokenAt ?? now;
  const sec = (end - a.firstTokenAt) / 1000;
  if (sec < 0.5) return 0;
  return a.chars / 4 / sec;
}
