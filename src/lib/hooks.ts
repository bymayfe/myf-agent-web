"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

export function useNow(active: boolean, interval = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(t);
  }, [active, interval]);
  return now;
}

export function useMedia(query: string, serverValue = false): boolean {
  const subscribe = useCallback(
    (cb: () => void) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    [query],
  );
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => serverValue);
}

export type Theme = "system" | "light" | "dark";

const themeListeners = new Set<() => void>();
function readTheme(): Theme {
  try {
    const t = localStorage.getItem("myf.theme");
    return t === "light" || t === "dark" ? t : "system";
  } catch {
    return "system";
  }
}

export function useTheme(): [Theme, (t: Theme) => void] {
  const theme = useSyncExternalStore(
    (cb) => {
      themeListeners.add(cb);
      return () => themeListeners.delete(cb);
    },
    readTheme,
    () => "system" as Theme,
  );
  const set = useCallback((t: Theme) => {
    try {
      if (t === "system") {
        localStorage.removeItem("myf.theme");
        document.documentElement.removeAttribute("data-theme");
      } else {
        localStorage.setItem("myf.theme", t);
        document.documentElement.setAttribute("data-theme", t);
      }
    } catch {
      /* ignore */
    }
    themeListeners.forEach((f) => f());
  }, []);
  return [theme, set];
}

/** Keeps a scrollable element pinned to the bottom unless the user scrolls up. */
export function useStickToBottom<T extends HTMLElement>(dep: unknown) {
  const ref = useRef<T>(null);
  const stuck = useRef(true);
  const onScroll = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (el && stuck.current) el.scrollTop = el.scrollHeight;
  }, [dep]);
  return { ref, onScroll };
}

export function fmtDuration(sec: number | undefined): string {
  if (sec == null || !Number.isFinite(sec)) return "–";
  if (sec < 60) return `${sec.toFixed(sec < 10 ? 1 : 0)}s`;
  const m = Math.floor(sec / 60);
  return `${m}d ${Math.round(sec % 60)}s`;
}
