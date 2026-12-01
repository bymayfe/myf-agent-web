// Explicit "start the engine" endpoint (button in the UI). Spawns the venv python detached.
import { spawn } from "node:child_process";
import { existsSync, openSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { readEngine } from "@/lib/engineConfig";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function healthy(): Promise<boolean> {
  const info = await readEngine();
  if (!info) return false;
  try {
    const r = await fetch(`http://127.0.0.1:${info.port}/api/health`, { signal: AbortSignal.timeout(1000), cache: "no-store" });
    return r.ok;
  } catch {
    return false;
  }
}

export async function POST(): Promise<Response> {
  if (await healthy()) return Response.json({ ok: true, message: "Motor zaten çalışıyor" });

  const agentDir = path.resolve(process.cwd(), "..", "agent_system");
  const isWin = process.platform === "win32";
  const venvPy = path.join(agentDir, ".venv", isWin ? "Scripts/python.exe" : "bin/python");
  const python = existsSync(venvPy) ? venvPy : isWin ? "python" : "python3";
  if (!existsSync(path.join(agentDir, "web_server.py"))) {
    return Response.json({ ok: false, message: "agent_system/web_server.py bulunamadı" }, { status: 500 });
  }
  try {
    const logPath = path.join(os.tmpdir(), "myf-engine.log");
    const out = openSync(logPath, "a");
    const child = spawn(python, ["web_server.py", "--port", "3005"], {
      cwd: agentDir,
      detached: true,
      stdio: ["ignore", out, out],
    });
    child.on("error", () => undefined);
    child.unref();
  } catch (e) {
    return Response.json({ ok: false, message: `Başlatılamadı: ${e instanceof Error ? e.message : e}` }, { status: 500 });
  }
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 500));
    if (await healthy()) return Response.json({ ok: true, message: "Motor başlatıldı" });
  }
  return Response.json({ ok: false, message: "Motor 15 sn içinde hazır olmadı" }, { status: 504 });
}
