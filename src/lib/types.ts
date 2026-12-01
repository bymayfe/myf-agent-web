// Engine protocol v1 types (docs/ENGINE_PROTOCOL.md). Events are the single source of truth.

export interface EventBase {
  seq: number;
  ts: string;
  session: string;
  run: string | null;
}

export interface AgentInfo {
  id: string;
  role: string;
  name: string;
  model?: string;
}

export interface RunOptions {
  full_autonomy: boolean;
  sandbox: boolean;
  start_from_role?: string;
  resume?: boolean;
}

export type EngineEvent = EventBase & { type: string; [k: string]: unknown };

export type AgentStatus = "pending" | "running" | "ok" | "error" | "partial";

export interface AgentState {
  id: string;
  role: string;
  name: string;
  model?: string;
  status: AgentStatus;
  step?: number;
  total?: number;
  startedAt?: number;
  firstTokenAt?: number;
  lastTokenAt?: number;
  chars: number;
  seconds?: number;
  tokens?: number;
  files: string[];
}

export interface FileEntry {
  path: string;
  agent: string;
  op: string;
  added: number;
  removed: number;
  diff: string;
  writes: number;
}

export interface FileRejection {
  path: string;
  agent: string;
  reason: string;
  detail: string;
}

export interface TestResult {
  ok: boolean;
  passed: number;
  failed: number;
  errors: number;
  error_type: string;
  file: string;
  summary: string;
  no_tests: boolean;
  ts: string;
}

export interface Progress {
  turn: number;
  max_turns: number;
  no_progress: number;
  passed: number;
  total: number;
  action: string;
}

export interface Budget {
  llm_calls: number;
  max_llm_calls: number;
  minutes: number;
  max_minutes: number;
}

export interface LogEntry {
  seq: number;
  level: string;
  text: string;
  ts: string;
}

export type RunStatus = "running" | "success" | "partial" | "failed" | "cancelled";

export interface RunState {
  id: string;
  brief: string;
  options: Partial<RunOptions>;
  status: RunStatus;
  summary?: string;
  agents: AgentState[];
  currentAgent: string | null;
  /** rolling tail of the current agent's streamed output */
  output: string;
  files: FileEntry[];
  rejected: FileRejection[];
  tests: TestResult[];
  progress: Progress | null;
  budget: Budget | null;
  logs: LogEntry[];
  startedAt: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
  thinking: string;
  client?: string;
  plan?: string;
  /** chat.done: coordinator approved / /run typed — the sending client should POST a run */
  startPipeline?: boolean;
  error?: string;
  /** chat.applied (mod 3): dosyalar yazıldı + test sonucu; next = otomatik düzeltme turu geliyor */
  applied?: ChatApplied;
  streaming: boolean;
  ts: string;
}

export interface ChatApplied {
  files: string[];
  tests: { ok: boolean; ran: number; passed: number } | null;
  next: boolean;
  turn: number;
  reverted?: boolean;
}

export interface PermissionOption {
  choice: string;
  label: string;
}

export interface PermissionState {
  id: string;
  /** engine-provided default choice ("1" | "7") */
  default: string;
  action: string;
  resource: string;
  agent: string;
  internal: boolean;
  options: PermissionOption[];
  rawOptions: unknown[];
  status: "pending" | "resolved";
  choice?: string;
  by?: string;
  resolvedAt?: number;
}

export interface SessionState {
  id: string;
  title: string;
  project_dir: string;
  mode: string;
  provider: string;
  model: string;
  lastSeq: number;
  messages: ChatMessage[];
  run: RunState | null;
  permissions: PermissionState[];
  /** presence: connected clients per kind (clients event) */
  clients: { cli: number; web: number };
  /** logs outside of a run (and kept after) */
  errors: string[];
}

export interface SessionSummary {
  id: string;
  title: string;
  project_dir: string;
  updated_at?: string;
  running: boolean;
  active?: boolean;
}
