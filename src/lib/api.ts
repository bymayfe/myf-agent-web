// Thin fetch helpers for the server-side engine proxy (/api/engine/*). The token never reaches the browser.
import type { RunOptions, SessionSummary } from "./types";

export class EngineDownError extends Error {
  constructor(message = "Motor çalışmıyor") {
    super(message);
    this.name = "EngineDownError";
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/engine/${path}`, {
      ...init,
      headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
      cache: "no-store",
    });
  } catch {
    throw new EngineDownError("Next sunucusuna ulaşılamıyor");
  }
  if (res.status === 503) throw new EngineDownError();
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const msg =
      data && typeof data === "object" && "message" in data
        ? String((data as { message: unknown }).message)
        : data && typeof data === "object" && "error" in data
          ? String((data as { error: unknown }).error)
          : `HTTP ${res.status}`;
    throw new ApiError(res.status, msg);
  }
  return data as T;
}

const post = <T>(path: string, body?: unknown) =>
  call<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });

export const api = {
  health: () => call<{ ok: boolean; version: string }>("health"),
  sessions: async (): Promise<SessionSummary[]> => {
    const r = await call<unknown>("sessions");
    const arr = Array.isArray(r) ? r : (r as { sessions?: unknown })?.sessions;
    return Array.isArray(arr) ? (arr as SessionSummary[]) : [];
  },
  createSession: (body: { title?: string; project_dir?: string }) => post<Record<string, unknown>>("sessions", body),
  activate: (id: string) => post<unknown>(`sessions/${encodeURIComponent(id)}/activate`),
  setFolder: (id: string, path: string, create: boolean) =>
    post<unknown>(`sessions/${encodeURIComponent(id)}/folder`, { path, create }),
  message: (id: string, text: string) =>
    post<unknown>(`sessions/${encodeURIComponent(id)}/message`, { text, client: "web" }),
  startRun: (id: string, options: RunOptions, brief?: string) =>
    post<unknown>(`sessions/${encodeURIComponent(id)}/runs`, { ...(brief ? { brief } : {}), options }),
  cancelRun: (run: string) => post<unknown>(`runs/${encodeURIComponent(run)}/cancel`),
  answer: (id: string, choice: string) => post<unknown>(`permissions/${encodeURIComponent(id)}`, { choice, client: "web" }),
  settings: () => call<Record<string, unknown>>("settings"),
  patchSettings: (patch: Record<string, unknown>) =>
    call<Record<string, unknown>>("settings", { method: "PATCH", body: JSON.stringify(patch) }),
  models: (provider?: string) => call<unknown>(`models${provider ? `?provider=${encodeURIComponent(provider)}` : ""}`),
};

export async function startEngine(): Promise<{ ok: boolean; message: string }> {
  try {
    const r = await fetch("/api/engine-control/start", { method: "POST", cache: "no-store" });
    const j = (await r.json()) as { ok?: boolean; message?: string };
    return { ok: !!j.ok, message: j.message ?? "" };
  } catch {
    return { ok: false, message: "Başlatma isteği başarısız" };
  }
}

export interface ModelItem {
  id: string;
  label: string;
  hint?: string;
}

/** Accepts string[], {models: [...]}, or objects with id/name. */
export function normalizeModels(raw: unknown): ModelItem[] {
  const arr = Array.isArray(raw) ? raw : Array.isArray((raw as { models?: unknown })?.models) ? (raw as { models: unknown[] }).models : [];
  const out: ModelItem[] = [];
  for (const m of arr) {
    if (typeof m === "string") out.push({ id: m, label: m });
    else if (m && typeof m === "object") {
      const r = m as Record<string, unknown>;
      const id = String(r.id ?? r.name ?? r.model ?? "");
      if (id) out.push({ id, label: String(r.label ?? r.name ?? id), hint: r.size ? String(r.size) : r.description ? String(r.description) : undefined });
    }
  }
  return out;
}
