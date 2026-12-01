"use client";
import { useEffect, useMemo } from "react";
import { X } from "lucide-react";
import { useMedia } from "@/lib/hooks";
import type { FileEntry } from "@/lib/types";

interface Line { kind: "add" | "del" | "ctx" | "hunk"; text: string; oldNo?: number; newNo?: number }

export function parseDiff(diff: string): Line[] {
  const out: Line[] = [];
  let o = 0, n = 0;
  for (const raw of diff.split("\n")) {
    if (raw.startsWith("+++") || raw.startsWith("---") || raw.startsWith("diff ") || raw.startsWith("index ")) continue;
    const h = raw.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/);
    if (h) { o = +h[1]; n = +h[2]; out.push({ kind: "hunk", text: raw }); continue; }
    if (raw.startsWith("+")) out.push({ kind: "add", text: raw.slice(1), newNo: n++ });
    else if (raw.startsWith("-")) out.push({ kind: "del", text: raw.slice(1), oldNo: o++ });
    else if (raw.startsWith("\\")) continue;
    else if (raw === "" ) continue;
    else out.push({ kind: "ctx", text: raw.slice(1), oldNo: o++, newNo: n++ });
  }
  return out;
}

const bg = (k: Line["kind"] | "empty") => (k === "add" ? "bg-[var(--add-bg)]" : k === "del" ? "bg-[var(--del-bg)]" : k === "hunk" ? "bg-surface2 text-muted" : k === "empty" ? "bg-surface2/50" : "");
const sign = (k: Line["kind"]) => (k === "add" ? "+" : k === "del" ? "−" : " ");

function Unified({ lines }: { lines: Line[] }) {
  return (
    <table className="w-full border-collapse font-mono text-xs">
      <tbody>
        {lines.map((l, i) => (
          <tr key={i} className={bg(l.kind)}>
            <td className="w-10 select-none px-2 text-right text-muted">{l.oldNo ?? ""}</td>
            <td className="w-10 select-none px-2 text-right text-muted">{l.newNo ?? ""}</td>
            <td className="w-4 select-none text-center">{l.kind === "hunk" ? "" : sign(l.kind)}</td>
            <td className="whitespace-pre-wrap break-all pr-3">{l.text || " "}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Split({ lines }: { lines: Line[] }) {
  const rows = useMemo(() => {
    const r: { l?: Line; r?: Line; hunk?: string }[] = [];
    let i = 0;
    while (i < lines.length) {
      const x = lines[i];
      if (x.kind === "hunk") { r.push({ hunk: x.text }); i++; }
      else if (x.kind === "ctx") { r.push({ l: x, r: x }); i++; }
      else {
        const dels: Line[] = [], adds: Line[] = [];
        while (i < lines.length && lines[i].kind === "del") dels.push(lines[i++]);
        while (i < lines.length && lines[i].kind === "add") adds.push(lines[i++]);
        for (let k = 0; k < Math.max(dels.length, adds.length); k++) r.push({ l: dels[k], r: adds[k] });
      }
    }
    return r;
  }, [lines]);
  const cell = (l: Line | undefined, no: number | undefined, side: "l" | "r") => (
    <>
      <td className={`w-10 select-none px-2 text-right text-muted ${bg(l ? l.kind : "empty")}`}>{no ?? ""}</td>
      <td className={`w-1/2 whitespace-pre-wrap break-all px-2 ${bg(l ? l.kind : "empty")} ${side === "l" ? "border-r border-line" : ""}`}>{l ? l.text || " " : ""}</td>
    </>
  );
  return (
    <table className="w-full table-fixed border-collapse font-mono text-xs">
      <colgroup><col className="w-10" /><col /><col className="w-10" /><col /></colgroup>
      <tbody>
        {rows.map((x, i) =>
          x.hunk !== undefined ? (
            <tr key={i} className="bg-surface2 text-muted"><td colSpan={4} className="px-2">{x.hunk}</td></tr>
          ) : (
            <tr key={i}>{cell(x.l, x.l?.oldNo, "l")}{cell(x.r, x.r?.newNo, "r")}</tr>
          ),
        )}
      </tbody>
    </table>
  );
}

export default function DiffViewer({ file, onClose }: { file: FileEntry; onClose: () => void }) {
  const wide = useMedia("(min-width: 1024px)");
  const lines = useMemo(() => parseDiff(file.diff), [file.diff]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/50 sm:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={`${file.path} farkı`} className="sheet-in flex w-full max-w-6xl flex-col overflow-hidden bg-surface shadow-[var(--shadow)] sm:rounded-xl sm:border sm:border-line">
        <header className="flex items-center gap-3 border-b border-line px-4 py-2.5">
          <span className="min-w-0 flex-1 truncate font-mono text-sm">{file.path}</span>
          <span className="text-xs text-ok">+{file.added}</span>
          <span className="text-xs text-err">−{file.removed}</span>
          <span className="hidden text-xs text-muted sm:inline">{wide ? "yan yana" : "birleşik"}</span>
          <button onClick={onClose} aria-label="Kapat" className="rounded p-1 text-muted hover:text-fg"><X size={18} /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-auto bg-bg">
          {lines.length === 0 ? <p className="p-6 text-sm text-muted">Fark verisi yok{file.op === "create" ? " (yeni dosya)" : ""}.</p> : wide ? <Split lines={lines} /> : <Unified lines={lines} />}
          {file.diff.length >= 20_000 && <p className="p-3 text-xs text-warn">Fark 20 KB&apos;a kırpılmış olabilir.</p>}
        </div>
      </div>
    </div>
  );
}
