// src/lib/pythonBackendClient.ts
//
// llmClient.ts'in callLlm()'ine BİREBİR aynı imzalı drop-in karşılığı.
// Aradaki fark: model çağrısını doğrudan Node'dan yapmak yerine, Python
// agent_system backend'inin (web_server.py) /api/llm/complete endpoint'ine
// proxy yapar. Böylece web ve CLI aynı model yönlendirme/context-budget/
// think-mode mantığını (llm_client.py::call_llm_stream) kullanır.
//
// Kullanım: route.ts / pipelineRunner.ts içindeki
//   import { callLlm } from "@/lib/llmClient";
// satırını
//   import { callLlm } from "@/lib/pythonBackendClient";
// ile değiştirin — çağrı yerleri (imza aynı olduğu için) değişmeden çalışır.

import type { ChatMessage, TokenType } from "@/types";

export type OnToken = (token: string, type: TokenType) => void;

export interface CallLlmOptions {
  messages: ChatMessage[];
  model: string;
  apiBase?: string; // Python tarafı kendi settings.py/config.py üzerinden model yönlendirmesini yapar, bu alan kullanılmaz — imza uyumu için tutuluyor.
  apiKey?: string; // aynı şekilde kullanılmaz, Python tarafı LLM_PARAMS'ı kendi yönetir.
  temperature?: number;
  maxTokens?: number;
  topP?: number; // Python tarafında henüz desteklenmiyor (llm_client.call_llm_stream'e eklenebilir).
  topK?: number; // aynı not.
  thinkMode?: boolean;
  warmup?: boolean;
  contextWindow?: number; // Python kendi context_budgeter'ını kullanıyor, burada yok sayılır.
  onToken?: OnToken;
  signal?: AbortSignal;
}

// Sunucu tarafı (Next.js "nodejs" runtime) -> Python backend. Tarayıcıdan DEĞİL,
// route.ts handler'ları içinden çağrılır, bu yüzden CORS/same-origin sorunu yok.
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

export async function callLlm(opts: CallLlmOptions): Promise<string> {
  const res = await fetch(`${PY_BACKEND_URL}/api/llm/complete`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messages: opts.messages,
      model: opts.model,
      temperature: opts.temperature,
      max_tokens: opts.maxTokens,
      think_mode: opts.thinkMode,
    }),
    signal: opts.signal,
  });

  if (!res.ok || !res.body) {
    throw new Error(`Python backend /api/llm/complete hatası: HTTP ${res.status}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullText = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const { frames, rest } = parseSseChunk(buffer);
    buffer = rest;

    for (const frame of frames) {
      if (frame.event === "token") {
        const { type, text } = frame.data as { type: TokenType; text: string };
        opts.onToken?.(text, type);
      } else if (frame.event === "done") {
        const { text, error } = frame.data as { text: string; error?: string };
        if (error) throw new Error(`Python backend LLM hatası: ${error}`);
        fullText = text;
      }
    }
  }

  return fullText;
}

// llmClient.ts'in isOllamaProvider() gibi yardımcılarına ihtiyaç duyan çağrı
// yerleri için: bu bilgi artık Python tarafında (settings.py) yönetiliyor,
// Node'un bunu bilmesine gerek yok. Geriye dönük uyumluluk için no-op:
export function isOllamaProvider(): boolean {
  return false;
}
