// Run: npm test   (node:test with native TS type stripping)
import test from "node:test";
import assert from "node:assert/strict";
import { emptySession, reduceAll, normalizeOptions, isOutsideProject, tokenRate } from "../src/lib/reducer.ts";

let seq = 0;
const ev = (type, data = {}) => ({ type, seq: ++seq, ts: new Date(1_700_000_000_000 + seq * 1000).toISOString(), session: "s", run: "r1", ...data });
const fresh = () => { seq = 0; return emptySession("s"); };

test("chat tokens stream into one message; thinking kept apart; done sets plan", () => {
  const s = reduceAll(fresh(), [
    ev("chat.user", { text: "hi", client: "cli" }),
    ev("chat.token", { role: "thinking", text: "hmm " }),
    ev("chat.token", { role: "assistant", text: "Merha" }),
    ev("chat.token", { role: "assistant", text: "ba" }),
    ev("chat.done", { text: "Merhaba", plan: "1. x" }),
  ]);
  assert.equal(s.messages.length, 2);
  assert.equal(s.messages[0].client, "cli");
  assert.equal(s.messages[1].thinking, "hmm ");
  assert.equal(s.messages[1].text, "Merhaba");
  assert.equal(s.messages[1].plan, "1. x");
  assert.equal(s.messages[1].streaming, false);
});

test("replayed events (seq <= lastSeq) are ignored", () => {
  const e = ev("chat.user", { text: "a" });
  const s = reduceAll(fresh(), [e, e]);
  assert.equal(s.messages.length, 1);
  assert.equal(s.lastSeq, e.seq);
});

test("run lifecycle: agents, files merge, tests, progress, budget, finish", () => {
  const s = reduceAll(fresh(), [
    ev("run.started", { run: "r1", brief: "b", options: {}, agents: [{ id: "pm", role: "PM", name: "PM" }, { id: "dev", role: "Developer", name: "Dev" }] }),
    ev("agent.started", { agent: "pm", role: "PM", name: "PM", step: 1, total: 2 }),
    ev("agent.token", { agent: "pm", text: "abcd" }),
    ev("agent.done", { agent: "pm", status: "ok", files: [], seconds: 3.2 }),
    ev("agent.started", { agent: "dev", role: "Developer", name: "Dev", step: 2, total: 2 }),
    ev("agent.token", { agent: "dev", text: "code" }),
    ev("file.written", { path: "a.py", agent: "dev", op: "create", added: 5, removed: 0, diff: "@@ -0,0 +1 @@\n+x" }),
    ev("file.written", { path: "a.py", agent: "dev", op: "patch", added: 2, removed: 1, diff: "@@ -1 +1 @@\n-x\n+y" }),
    ev("test.result", { ok: false, passed: 1, failed: 1, errors: 0, error_type: "A", file: "t.py", summary: "FAILED" }),
    ev("progress", { turn: 1, max_turns: 3, no_progress: 0, passed: 1, total: 2, action: "fix" }),
    ev("budget", { llm_calls: 2, max_llm_calls: 10, minutes: 0.5, max_minutes: 5 }),
    ev("run.finished", { run: "r1", status: "success", summary: "ok", files: ["a.py"] }),
  ]);
  const r = s.run;
  assert.equal(r.agents[0].status, "ok");
  assert.equal(r.agents[0].seconds, 3.2);
  assert.equal(r.agents[1].status, "ok"); // running agent closed on finish
  assert.equal(r.output, "code");
  assert.equal(r.files.length, 1);
  assert.equal(r.files[0].added, 7);
  assert.equal(r.files[0].writes, 2);
  assert.equal(r.tests[0].failed, 1);
  assert.equal(r.progress.turn, 1);
  assert.equal(r.budget.llm_calls, 2);
  assert.equal(r.status, "success");
});

test("permission request then resolved by cli", () => {
  const s = reduceAll(fresh(), [
    ev("permission.request", { id: "p1", action: "run", resource: "ls", agent: "dev", internal: false, options: ["1) Evet", "7) Hayır"] }),
    ev("permission.resolved", { id: "p1", choice: "7", by: "cli" }),
  ]);
  assert.equal(s.permissions[0].status, "resolved");
  assert.equal(s.permissions[0].by, "cli");
  assert.deepEqual(s.permissions[0].options, [{ choice: "1", label: "Evet" }, { choice: "7", label: "Hayır" }]);
});

test("normalizeOptions falls back to 7 defaults; objects supported", () => {
  assert.equal(normalizeOptions([]).length, 7);
  assert.deepEqual(normalizeOptions([{ choice: "2", label: "x" }]), [{ choice: "2", label: "x" }]);
});

test("isOutsideProject", () => {
  assert.equal(isOutsideProject({ action: "write", resource: "/etc/hosts" }, "/home/u/p"), true);
  assert.equal(isOutsideProject({ action: "write", resource: "/home/u/p/src/a.py" }, "/home/u/p"), false);
  assert.equal(isOutsideProject({ action: "run", resource: "pip install x" }, "/home/u/p"), false);
});

test("tokenRate estimates chars/4 per second", () => {
  const a = { status: "ok", chars: 400, firstTokenAt: 0, lastTokenAt: 10_000 };
  assert.equal(tokenRate(a, 20_000), 10);
});

test("engine error event is recorded", () => {
  const s = reduceAll(fresh(), [ev("error", { message: "boom" })]);
  assert.deepEqual(s.errors, ["boom"]);
});

test("clients presence event (snapshot without seq) updates counts and is never deduped", () => {
  const e1 = ev("chat.user", { text: "a" });
  let s = reduceAll(fresh(), [e1]);
  s = reduceAll(s, [{ type: "clients", ts: e1.ts, session: "s", run: null, cli: 1, web: 2 }]);
  assert.deepEqual(s.clients, { cli: 1, web: 2 });
  s = reduceAll(s, [{ type: "clients", ts: e1.ts, session: "s", run: null, cli: 0, web: 1 }]);
  assert.deepEqual(s.clients, { cli: 0, web: 1 });
  assert.equal(s.lastSeq, e1.seq); // un-sequenced snapshots do not disturb seq tracking
});

test("permission.request uses engine labels, default and key", () => {
  const options = [{ key: "1", label: "Sadece 1 kez izin ver" }, { key: "7", label: "Reddet" }];
  const s = reduceAll(fresh(), [ev("permission.request", { id: "p1", action: "run", resource: "x", agent: "Dev", internal: false, default: "7", options })]);
  const p = s.permissions[0];
  assert.equal(p.default, "7");
  assert.deepEqual(p.options, [{ choice: "1", label: "Sadece 1 kez izin ver" }, { choice: "7", label: "Reddet" }]);
});

test("chat.done carries start_pipeline and error", () => {
  const s = reduceAll(fresh(), [ev("chat.user", { text: "onay", client: "web" }), ev("chat.done", { text: "", error: "LLM yok", start_pipeline: false }),
    ev("chat.user", { text: "ok", client: "web" }), ev("chat.done", { text: "tamam", start_pipeline: true })]);
  assert.equal(s.messages[1].error, "LLM yok");
  assert.equal(s.messages[1].startPipeline, false);
  assert.equal(s.messages[3].startPipeline, true);
});

test("test.result with zero tests is flagged no_tests (neutral), failures are not", () => {
  const s = reduceAll(fresh(), [
    ev("run.started", { run: "r1", brief: "b", options: {}, agents: [] }),
    ev("test.result", { ok: true, passed: 0, failed: 0, errors: 0, summary: "" }),
    ev("test.result", { ok: true, passed: 3, failed: 0, errors: 0, summary: "" }),
    ev("test.result", { ok: false, passed: 0, failed: 0, errors: 0, summary: "x" }),
  ]);
  assert.deepEqual(s.run.tests.map((t) => t.no_tests), [true, false, false]);
});

test("chat.applied attaches files and test result to the last assistant message", () => {
  const s = reduceAll(fresh(), [
    ev("chat.user", { text: "yaz", client: "web" }), ev("chat.done", { text: "kod" }),
    ev("chat.applied", { files: ["a.py"], tests: { ok: false, ran: 2, passed: 1 }, next: true, turn: 0 }),
    ev("chat.user", { text: "FAILED ...", client: "auto" }),
  ]);
  assert.deepEqual(s.messages[1].applied, { files: ["a.py"], tests: { ok: false, ran: 2, passed: 1 }, next: true, turn: 0 });
  assert.equal(s.messages[2].client, "auto");
});
