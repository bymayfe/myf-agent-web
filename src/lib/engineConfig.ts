// Server-only: locate the engine via ~/.myfcli/engine.json (re-read when the file changes).
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

export interface EngineInfo {
  pid: number;
  port: number;
  token: string;
}

export function engineFile(): string {
  return process.env.MYF_ENGINE_FILE || path.join(os.homedir(), ".myfcli", "engine.json");
}

let cache: { mtimeMs: number; file: string; info: EngineInfo } | null = null;

export async function readEngine(): Promise<EngineInfo | null> {
  const file = engineFile();
  try {
    const st = await fs.stat(/*turbopackIgnore: true*/ file);
    if (cache && cache.file === file && cache.mtimeMs === st.mtimeMs) return cache.info;
    const j = JSON.parse(await fs.readFile(/*turbopackIgnore: true*/ file, "utf8")) as Partial<EngineInfo>;
    if (typeof j.port !== "number" || typeof j.token !== "string") return null;
    const info = { pid: Number(j.pid ?? 0), port: j.port, token: j.token };
    cache = { mtimeMs: st.mtimeMs, file, info };
    return info;
  } catch {
    cache = null;
    return null;
  }
}

export const ENGINE_DOWN_MESSAGE = "Motor çalışmıyor — CLI'yı açın veya `python web_server.py` başlatın";
