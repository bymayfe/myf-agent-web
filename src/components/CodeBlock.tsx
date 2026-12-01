"use client";
import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";

const ALIASES: Record<string, string> = { js: "javascript", ts: "typescript", py: "python", sh: "bash", shell: "bash", yml: "yaml", md: "markdown" };
const KNOWN = new Set(["javascript", "typescript", "tsx", "jsx", "python", "bash", "json", "yaml", "html", "css", "markdown", "diff", "sql", "go", "rust", "java", "c", "cpp", "toml", "text"]);

export default function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  const [html, setHtml] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const l0 = (lang ?? "").toLowerCase();
  const l = ALIASES[l0] ?? l0;
  const useLang = KNOWN.has(l) ? l : "text";

  useEffect(() => {
    let off = false;
    // Skip highlighting of huge blocks and of text-only blocks.
    if (useLang === "text" || code.length > 20_000) return;
    const t = setTimeout(async () => {
      try {
        const { codeToHtml } = await import("shiki");
        const out = await codeToHtml(code, { lang: useLang, themes: { light: "github-light", dark: "github-dark" }, defaultColor: false });
        if (!off) setHtml(out);
      } catch {
        /* plain fallback */
      }
    }, 150);
    return () => {
      off = true;
      clearTimeout(t);
    };
  }, [code, useLang]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <div className="codebox my-3 overflow-hidden rounded-lg border border-line bg-code">
      <div className="flex items-center justify-between border-b border-line px-3 py-1 text-xs text-muted">
        <span className="font-mono">{lang || "text"}</span>
        <button onClick={copy} className="flex items-center gap-1 rounded px-1.5 py-0.5 hover:text-fg" aria-label="Kodu kopyala">
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? "Kopyalandı" : "Kopyala"}
        </button>
      </div>
      {html ? (
        <div dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <pre>
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
}
