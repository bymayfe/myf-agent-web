// Server-side proxy to the MYF engine. Adds the bearer token; the browser never sees it.
// SSE (/api/engine/events) is streamed through; client disconnect aborts the upstream request.
import { ENGINE_DOWN_MESSAGE, readEngine } from "@/lib/engineConfig";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ path: string[] }> };

function down(): Response {
  return Response.json({ error: "engine_down", message: ENGINE_DOWN_MESSAGE }, { status: 503 });
}

async function proxy(req: Request, ctx: Ctx): Promise<Response> {
  const { path } = await ctx.params;
  if (!path?.length || path.some((p) => p === ".." || p === "." || p.includes("/") || p.includes("\\"))) {
    return Response.json({ error: "bad_path" }, { status: 400 });
  }
  const info = await readEngine();
  if (!info) return down();

  const url = new URL(req.url);
  const target = `http://127.0.0.1:${info.port}/api/${path.map(encodeURIComponent).join("/")}${url.search}`;

  const headers = new Headers();
  headers.set("authorization", `Bearer ${info.token}`);
  const ct = req.headers.get("content-type");
  if (ct) headers.set("content-type", ct);
  const accept = req.headers.get("accept");
  if (accept) headers.set("accept", accept);

  const isSse = req.method === "GET" && path.length === 1 && path[0] === "events";

  // Abort upstream when the browser disconnects (works for SSE and slow calls).
  const ac = new AbortController();
  const onAbort = () => ac.abort();
  if (req.signal.aborted) ac.abort();
  else req.signal.addEventListener("abort", onAbort, { once: true });

  let body: ArrayBuffer | undefined;
  if (req.method !== "GET" && req.method !== "HEAD") body = await req.arrayBuffer();

  let upstream: Response;
  try {
    upstream = await fetch(target, { method: req.method, headers, body, signal: ac.signal, cache: "no-store" });
  } catch {
    req.signal.removeEventListener("abort", onAbort);
    return down();
  }

  const out = new Headers();
  const upCt = upstream.headers.get("content-type");
  if (upCt) out.set("content-type", upCt);
  out.set("cache-control", "no-store, no-transform");

  if (isSse && upstream.body) {
    out.set("x-accel-buffering", "no");
    out.set("connection", "keep-alive");
    // Pipe through a TransformStream-less passthrough; cancel() on the client side aborts upstream.
    const reader = upstream.body.getReader();
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const { done, value } = await reader.read();
          if (done) controller.close();
          else controller.enqueue(value);
        } catch {
          try {
            controller.close();
          } catch {
            /* already closed */
          }
        }
      },
      cancel() {
        ac.abort();
        void reader.cancel().catch(() => undefined);
      },
    });
    return new Response(stream, { status: upstream.status, headers: out });
  }

  req.signal.removeEventListener("abort", onAbort);
  return new Response(upstream.status === 204 ? null : upstream.body, { status: upstream.status, headers: out });
}

export const GET = proxy;
export const POST = proxy;
export const PATCH = proxy;
export const PUT = proxy;
export const DELETE = proxy;
