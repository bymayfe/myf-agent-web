"use client";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme, type Theme } from "@/lib/hooks";

const NEXT: Record<Theme, Theme> = { system: "light", light: "dark", dark: "system" };
const LABEL: Record<Theme, string> = { system: "Sistem teması", light: "Açık tema", dark: "Koyu tema" };

export default function ThemeToggle() {
  const [theme, setTheme] = useTheme();
  const Icon = theme === "light" ? Sun : theme === "dark" ? Moon : Monitor;
  return (
    <button
      onClick={() => setTheme(NEXT[theme])}
      className="rounded-md p-1.5 text-muted hover:bg-surface2 hover:text-fg"
      aria-label={`${LABEL[theme]} (değiştirmek için tıkla)`}
      title={LABEL[theme]}
    >
      <Icon size={17} />
    </button>
  );
}
