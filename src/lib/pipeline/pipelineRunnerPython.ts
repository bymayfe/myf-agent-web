// src/lib/pipeline/pipelineRunnerPython.ts
//
// executePipeline()'a BİREBİR aynı imzalı drop-in karşılığı (bkz. pipelineRunner.ts).
// Fark: PM→Architect→Developer→QA→Reviewer→Doc→Optimizer adımlarını Node'da
// zayıf, jenerik promptlarla yeniden yazmak yerine, Python agent_system'ın
// GERÇEK motorunu (main.run_pipeline — role_templates.json'daki disiplinli
// promptlar, fix_engine.py, laya_engine.py, loop breaker, codebase graph,
// diff engine) /api/pipeline/run üzerinden SSE ile çalıştırır.
//
// Kullanım: pipeline/route.ts içindeki
//   import { executePipeline } from "@/lib/pipeline/pipelineRunner";
// satırını
//   import { executePipeline } from "@/lib/pipeline/pipelineRunnerPython";
// ile değiştirin.
//
// NOT — bilinçli basitleştirme: Node tarafında "tam otonomi" / "sandbox"
// için ayrı bir UI/akış yok, tek bir settings.permission_mode alanı var.
// Bu proxy, permission_mode === "sandbox" veya "full_autonomy" ise
// full_autonomy+sandbox'ı açık gönderir; "ask"/"session_allow" ise Python
// tarafında permission_manager devrede kalır ve gerçek onay akışı için
// pipeline/route.ts'in de /api/pipeline/run'ın "permission_request"
// event'lerini dinleyip PermissionPrompt.tsx'e iletmesi + kullanıcı
// kararını /api/permission/respond'a POST etmesi gerekir (bkz. plan FAZ 1.5/2.4
// — bu proxy o event'i olduğu gibi yukarı fırlatır, tüketmek çağırana düşer).

import type { PipelineStepEvent, PipelineOptions } from "./pipelineRunner";
export type { PipelineStepEvent, PipelineOptions };

const PY_BACKEND_URL = process.env.PY_BACKEND_URL || "http://localhost:3005";

interface SseFrame {
  event: string;
  data: unknown;
}

function parseSseChunk(buffer: string): { frames: SseFrame[]; rest: string } {
  const frames: SseFrame[] = [];
  const blocks = buffer.split("\n\n");
  const rest = blocks.pop() ?? "";
  for (const block of blocks) {
    const lines = block.split("\n");
    let event = "message";
    let data = "";
    for (const line of lines) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data = line.slice(5).trim();
    }
    if (data) {
      try {
        frames.push({ event, data: JSON.parse(data) });
      } catch {
        frames.push({ event, data });
      }
    }
  }
  return { frames, rest };
}

// Python'un permission_manager.py check_permission() 1-7 seçenekli menüsünün
// web tarafındaki 4 seçenekli (PermissionPrompt.tsx) karşılığı — approval_hook
// bu adları bekliyor (web_server.py::_web_approval_hook).
export type WebPermissionDecision = "once" | "file" | "session" | "deny";

export interface PipelineOptionsPython extends PipelineOptions {
  /** permission_request event'i geldiğinde çağrılır; kullanıcı kararını
   * bekleyip Promise ile döndürmeli. Verilmezse tüm izin istekleri
   * güvenli tarafta reddedilir (Python tarafı 600sn timeout'ta zaten deny eder). */
  onPermissionRequest?: (req: {
    id: string;
    action: string;
    resource: string;
    agentName: string;
    isExternal: boolean;
  }) => Promise<WebPermissionDecision>;
}

async function respondPermission(id: string, decision: WebPermissionDecision) {
  try {
    await fetch(`${PY_BACKEND_URL}/api/permission/respond`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, decision }),
    });
  } catch {
    // Bağlantı koparsa Python tarafı zaten 600sn sonra deny'a düşer.
  }
}

export async function executePipeline(options: PipelineOptionsPython): Promise<string> {
  const sandbox =
    options.settings.permission_mode === "sandbox" ||
    options.settings.permission_mode === "full_autonomy";
  const fullAutonomy = options.settings.permission_mode === "full_autonomy" || sandbox;

  const res = await fetch(`${PY_BACKEND_URL}/api/pipeline/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      project_brief: options.projectRequirement,
      project_dir: options.projectDir,
      full_autonomy: fullAutonomy,
      sandbox,
    }),
  });

  if (!res.ok || !res.body) {
    throw new Error(`Python backend /api/pipeline/run hatası: HTTP ${res.status}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalReport = "";
  let pipelineError: string | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const { frames, rest } = parseSseChunk(buffer);
    buffer = rest;

    for (const frame of frames) {
      if (frame.event === "pipeline_step") {
        options.onEvent(frame.data as PipelineStepEvent);
      } else if (frame.event === "permission_request") {
        const req = frame.data as {
          id: string; action: string; resource: string; agentName: string; isExternal: boolean;
        };
        if (options.onPermissionRequest) {
          // Kullanıcı kararını bekle, sonra Python'a geri bildir — akış bu
          // sırada Python tarafında zaten bloklu bekliyor (bkz. web_server.py
          // _web_approval_hook), burada await etmek stream'i durdurmaz çünkü
          // Python yeni pipeline_step event'i göndermeden önce zaten bu
          // kararı bekliyor olacak.
          const decision = await options.onPermissionRequest(req);
          await respondPermission(req.id, decision);
        } else {
          await respondPermission(req.id, "deny");
        }
      } else if (frame.event === "pipeline_done") {
        const result = frame.data as { ok: boolean; error?: string; result?: Record<string, unknown> };
        if (!result.ok) {
          pipelineError = result.error || "Pipeline bilinmeyen bir hatayla sonlandı.";
        } else {
          finalReport = JSON.stringify(result.result ?? {});
        }
      }
    }
  }

  if (pipelineError) {
    throw new Error(pipelineError);
  }
  return finalReport;
}
