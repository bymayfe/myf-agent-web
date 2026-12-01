#!/usr/bin/env node
// Fake MYF engine implementing docs/ENGINE_PROTOCOL.md with scripted events (no Python needed).
// Usage: node scripts/fake-engine.mjs [--port 3005] [--force]
// Writes ~/.myfcli/engine.json (or $MYF_ENGINE_FILE; set the same env for `npm run dev`).
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const PORT = Number(arg("--port", process.env.PORT || 3005));
const FILE = process.env.MYF_ENGINE_FILE || path.join(os.homedir(), ".myfcli", "engine.json");
const TOKEN = crypto.randomBytes(16).toString("hex");
const FAST = argv.includes("--fast");
const sleep = (ms) => new Promise((r) => setTimeout(r, FAST ? Math.min(ms, 5) : ms));

if (fs.existsSync(FILE) && !argv.includes("--force")) {
  try {
    const old = JSON.parse(fs.readFileSync(FILE, "utf8"));
    process.kill(old.pid, 0);
    console.error(`${FILE} points to live pid ${old.pid}; refusing to overwrite (use --force or MYF_ENGINE_FILE=...)`);
    process.exit(1);
  } catch { /* stale */ }
}

let activeId = null;
const anyRunning = () => [...sessions.values()].some((x) => x.run);
const sessions = new Map(); // id -> {meta, events[], seq, clients:Set, run, perms:Map}

function mkSession(title, project_dir) {
  const id = crypto.randomBytes(4).toString("hex");
  const s = { id, title: title || "Yeni oturum", project_dir: project_dir || path.join(os.homedir(), "myf-projects", id),
    updated_at: new Date().toISOString(), mode: "1", provider: "ollama", model: "qwen2.5-coder:14b",
    events: [], seq: 0, clients: new Set(), presence: { cli: 0, web: 0 }, run: null, perms: new Map(), cancel: false };
  sessions.set(id, s);
  if (!activeId) activeId = id;
  emit(s, "session", { project_dir: s.project_dir, title: s.title, mode: s.mode, provider: s.provider, model: s.model });
  return s;
}

function emit(s, type, data = {}) {
  const ev = { seq: ++s.seq, ts: new Date().toISOString(), session: s.id, run: s.run?.id ?? null, ...data };
  s.events.push({ type, ev });
  if (s.events.length > 2000) s.events.shift();
  s.updated_at = ev.ts;
  const frame = `id: ${ev.seq}\nevent: ${type}\ndata: ${JSON.stringify(ev)}\n\n`;
  for (const res of s.clients) res.write(frame);
}

const SETTINGS = { provider: "ollama", model: "qwen2.5-coder:14b", execution_mode: "pipeline", permission_mode: "ask", think_mode: "auto", num_ctx: 32768, max_output_tokens: 4096 };
const PERM_OPTIONS = [["1", "Bir kez izin ver"], ["2", "Bu dosyaya hep izin ver"], ["3", "Bu klasöre hep izin ver"], ["4", "Projede bu işleme hep izin ver"], ["5", "Proje içinde tam yetki"], ["6", "Her yerde tam yetki (tehlikeli)"], ["7", "Reddet"]].map(([key, label]) => ({ key, label }));
const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
const readBody = (req) => new Promise((r) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { try { r(b ? JSON.parse(b) : {}); } catch { r({}); } }); });

const PLAN = `## Plan: Todo CLI\n\n1. **PM** – gereksinimleri çıkar\n2. **Architect** – tek dosyalı yapı\n3. **Developer** – \`todo.py\` yaz\n4. QA – testler\n\n- stdlib-only\n- JSON depolama`;

async function chat(s, text) {
  emit(s, "chat.user", { text, client: "web" });
  const think = "Kullanıcı bir todo uygulaması istiyor. Basit tutmalıyım: stdlib, tek dosya. Plan çıkarayım.";
  for (const w of think.split(" ")) { emit(s, "chat.token", { role: "thinking", text: w + " " }); await sleep(15); }
  const reply = `Anladım. İşte önerim:\n\n<<PLAN>>\n${PLAN}\n<<PLAN>>\n\n\`\`\`python\nprint("merhaba")\n\`\`\`\n\nHazırsan **Başlat**'a bas.`;
  const shown = reply;
  for (const w of shown.split(/(?<= )/)) { emit(s, "chat.token", { role: "assistant", text: w }); await sleep(12); }
  emit(s, "chat.done", { text: shown.replace(/<<PLAN>>[\s\S]*?<<PLAN>>\n?/, PLAN + "\n"), plan: PLAN, start_pipeline: /^(onay|başla|\/run)$/i.test(text.trim()) });
}

const AGENTS = [
  ["pm", "PM", "Ürün Yöneticisi"], ["architect", "Architect", "Mimar"], ["developer", "Developer", "Geliştirici"],
  ["qa", "QA", "Test"], ["reviewer", "Reviewer", "Gözden Geçiren"], ["docs", "Docs", "Dokümantasyon"],
];
const DIFF = (p) => `--- a/${p}\n+++ b/${p}\n@@ -1,4 +1,7 @@\n import json\n-def load():\n-    return []\n+import sys\n+\n+def load(path="todos.json"):\n+    try:\n+        return json.load(open(path))\n+    except FileNotFoundError:\n+        return []\n \n def main():\n     print(load())\n`;

async function runPipeline(s, brief, options) {
  const run = { id: "r" + crypto.randomBytes(3).toString("hex") };
  s.run = run; s.cancel = false;
  emit(s, "run.started", { run: run.id, brief: brief || PLAN, options, agents: AGENTS.map(([id, role, name]) => ({ id, role, name, model: "qwen2.5-coder:14b" })) });
  let calls = 0; const t0 = Date.now();
  const budget = () => emit(s, "budget", { llm_calls: calls, max_llm_calls: 40, minutes: +((Date.now() - t0) / 60000 * 30).toFixed(1), max_minutes: 20 });
  for (let i = 0; i < AGENTS.length && !s.cancel; i++) {
    const [id, role, name] = AGENTS[i];
    emit(s, "agent.started", { agent: id, role, name, model: "qwen2.5-coder:14b", step: i + 1, total: AGENTS.length });
    emit(s, "log", { level: "info", text: `[${role}] başladı` });
    const n = 30 + i * 6;
    for (let k = 0; k < n && !s.cancel; k++) { emit(s, "agent.token", { agent: id, text: k % 7 === 6 ? " token\n" : ` ${role.toLowerCase()}_${k}` }); await sleep(40); }
    calls++; budget();
    const files = [];
    if (id === "developer") {
      for (const p of ["todo.py", "storage.py"]) {
        emit(s, "file.written", { path: p, agent: id, op: "create", added: 42, removed: 0, diff: DIFF(p) });
        files.push(p); await sleep(200);
      }
      if (!options.sandbox) {
        const pid = "p" + crypto.randomBytes(2).toString("hex");
        emit(s, "permission.request", { id: pid, action: "run_command", resource: "pip install rich", agent: id, internal: true, default: "1", options: PERM_OPTIONS });
        await new Promise((r) => s.perms.set(pid, r));
      }
      const pid2 = "p" + crypto.randomBytes(2).toString("hex");
      emit(s, "permission.request", { id: pid2, action: "write_outside_project", resource: "/etc/hosts", agent: id, internal: false, default: "7", options: PERM_OPTIONS });
      await new Promise((r) => s.perms.set(pid2, r));
    }
    if (id === "qa") {
      for (let turn = 1; turn <= 2; turn++) {
        emit(s, "progress", { turn, max_turns: 3, no_progress: turn - 1, passed: turn === 1 ? 3 : 5, total: 5, action: turn === 1 ? "micro-fix" : "verify" });
        emit(s, "test.result", turn === 1
          ? { ok: false, passed: 3, failed: 2, errors: 0, error_type: "AssertionError", file: "tests/test_todo.py", summary: "FAILED tests/test_todo.py::test_add - assert 0 == 1\nFAILED tests/test_todo.py::test_done - KeyError: 'id'" }
          : { ok: true, passed: 5, failed: 0, errors: 0, error_type: "", file: "tests/test_todo.py", summary: "5 passed in 0.31s" });
        emit(s, "file.rejected", turn === 1 ? { path: "todo.py", agent: id, reason: "patch_not_found", detail: "SEARCH bloğu eşleşmedi" } : { path: "x.py", agent: id, reason: "out_of_scope", detail: "x" });
        emit(s, "log", { level: turn === 1 ? "warning" : "info", text: `Test turu ${turn}` });
        await sleep(300);
      }
    }
    emit(s, "agent.done", { agent: id, status: "ok", files, seconds: +(n * 0.04).toFixed(1), tokens: n * 12 });
  }
  emit(s, "run.finished", { run: run.id, status: s.cancel ? "cancelled" : "success", summary: s.cancel ? "İptal edildi" : "5/5 test geçti, 2 dosya yazıldı", files: ["todo.py", "storage.py"] });
  s.run = null;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const p = url.pathname;
  if (req.method === "GET" && p === "/api/health") return json(res, 200, { ok: true, version: "1" });
  if (req.headers.authorization !== `Bearer ${TOKEN}`) return json(res, 401, { error: "unauthorized" });
  let m;
  if (req.method === "GET" && p === "/api/events") {
    const s = sessions.get(url.searchParams.get("session") || "");
    if (!s) return json(res, 404, { error: "no session" });
    const since = Number(url.searchParams.get("since") || 0);
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
    const client = url.searchParams.get("client");
    if (client === "cli" || client === "web") { s.presence[client]++; emit(s, "clients", { ...s.presence }); }
    // connect snapshots carry no id/seq
    const snap = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ ts: new Date().toISOString(), session: s.id, run: s.run?.id ?? null, type, ...data })}\n\n`);
    snap("session", { project_dir: s.project_dir, title: s.title, mode: s.mode, provider: s.provider, model: s.model });
    snap("clients", { ...s.presence });
    for (const { type, ev } of s.events) if (ev.seq > since) res.write(`id: ${ev.seq}\nevent: ${type}\ndata: ${JSON.stringify(ev)}\n\n`);
    s.clients.add(res);
    const ping = setInterval(() => res.write(": ping\n\n"), 15000);
    req.on("close", () => { clearInterval(ping); s.clients.delete(res); if (client === "cli" || client === "web") { s.presence[client] = Math.max(0, s.presence[client] - 1); emit(s, "clients", { ...s.presence }); } });
    return;
  }
  if (req.method === "GET" && p === "/api/sessions") return json(res, 200, { sessions: [...sessions.values()].map((s) => ({ id: s.id, title: s.title, project_dir: s.project_dir, updated_at: s.updated_at, running: !!s.run, active: s.id === activeId })) });
  if (req.method === "POST" && p === "/api/sessions") {
    const b = await readBody(req); const s = mkSession(b.title, b.project_dir);
    return json(res, 200, { id: s.id, title: s.title, project_dir: s.project_dir });
  }
  if ((m = p.match(/^\/api\/sessions\/([^/]+)\/(activate|folder|message|runs|files|file)$/))) {
    const s = sessions.get(m[1]); if (!s) return json(res, 404, { error: "no session" });
    if (m[2] === "activate") { if (anyRunning() && activeId !== s.id) return json(res, 409, { error: "çalışma sürerken oturum değiştirilemez" }); activeId = s.id; return json(res, 200, { ok: true, id: s.id, project_dir: s.project_dir, title: s.title, mode: s.mode, provider: s.provider, model: s.model }); }
    if (m[2] === "folder") { const b = await readBody(req); s.project_dir = b.path; emit(s, "session", { project_dir: s.project_dir, title: s.title, mode: s.mode, provider: s.provider, model: s.model }); return json(res, 200, { ok: true }); }
    if (m[2] === "message") { const b = await readBody(req); if (s.title === "Yeni oturum") { s.title = String(b.text).slice(0, 32); emit(s, "session", { project_dir: s.project_dir, title: s.title, mode: s.mode, provider: s.provider, model: s.model }); } chat(s, String(b.text)); return json(res, 202, { ok: true, queued: !!s.run }); }
    if (m[2] === "runs") { if (anyRunning()) return json(res, 409, { error: "Başka bir çalışma sürüyor" }); const b = await readBody(req); runPipeline(s, b.brief, b.options || {}); return json(res, 202, { ok: true, run: s.run?.id ?? null, session: s.id }); }
    if (m[2] === "files") return json(res, 200, { files: [{ path: "todo.py", size: 120 }, { path: "storage.py", size: 80 }] });
    return json(res, 200, { path: url.searchParams.get("path") || "", content: "" });
  }
  if (req.method === "POST" && (m = p.match(/^\/api\/runs\/([^/]+)\/cancel$/))) {
    for (const s of sessions.values()) if (s.run?.id === m[1]) { s.cancel = true; for (const r of s.perms.values()) r(); s.perms.clear(); }
    return json(res, 200, { ok: true, run: m[1] });
  }
  if (req.method === "POST" && (m = p.match(/^\/api\/permissions\/([^/]+)$/))) {
    const b = await readBody(req);
    if (!/^[1-7]$/.test(String(b.choice))) return json(res, 400, { error: "bad choice" });
    for (const s of sessions.values()) if (s.perms.has(m[1])) {
      emit(s, "permission.resolved", { id: m[1], choice: String(b.choice), by: b.client || "web" });
      s.perms.get(m[1])(); s.perms.delete(m[1]); return json(res, 200, { ok: true, resolved: true, choice: String(b.choice) });
    }
    return json(res, 404, { error: "unknown permission" });
  }
  if (p === "/api/settings") {
    if (req.method === "PATCH") {
      const b = await readBody(req);
      for (const k of ["provider", "model", "execution_mode", "think_mode"]) if (b[k] !== undefined) SETTINGS[k] = b[k];
      for (const s of sessions.values()) { s.model = SETTINGS.model; s.provider = SETTINGS.provider; emit(s, "session", { project_dir: s.project_dir, title: s.title, mode: s.mode, provider: s.provider, model: s.model }); }
    }
    return json(res, 200, SETTINGS);
  }
  if (p === "/api/models") return json(res, 200, { provider: url.searchParams.get("provider") || SETTINGS.provider, active: SETTINGS.model, models: ["qwen2.5-coder:14b", "qwen3:8b", "llama3.1:8b", "deepseek-r1:14b"] });
  json(res, 404, { error: "not found" });
});

server.listen(PORT, "127.0.0.1", () => {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify({ pid: process.pid, port: PORT, token: TOKEN, started_at: new Date().toISOString(), version: "1" }), { mode: 0o600 });
  const s = mkSession("Örnek oturum");
  emit(s, "chat.user", { text: "Merhaba, bir todo uygulaması yapalım", client: "cli" });
  emit(s, "chat.done", { text: "Tabii! Ne tür bir todo uygulaması istersin?" });
  console.log(`fake engine on 127.0.0.1:${PORT}  (${FILE})`);
});
const bye = () => { try { fs.unlinkSync(FILE); } catch { /* */ } process.exit(0); };
process.on("SIGINT", bye); process.on("SIGTERM", bye);
