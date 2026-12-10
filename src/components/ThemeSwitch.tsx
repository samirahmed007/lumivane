"use client";
import { Monitor, Moon, Sun } from "lucide-react";
import { cx } from "@/lib/client";
import { THEMES, useTheme, type ThemeMode } from "@/lib/theme";

const ICONS: Record<ThemeMode, typeof Sun> = { dark: Moon, light: Sun, system: Monitor };

/** Segmented theme picker — Dark · Light · System. */
export function ThemePicker({ compact = false }: { compact?: boolean }) {
  const { mode, setTheme } = useTheme();
  if (compact) {
    return (
      <div className="inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-[var(--inset)] ring-1 ring-[var(--border)]">
        {THEMES.map((t) => {
          const Icon = ICONS[t.id];
          const on = mode === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setTheme(t.id)}
              title={`${t.label} theme — ${t.hint}`}
              aria-label={`${t.label} theme`}
              aria-pressed={on}
              className={cx(
                "size-7 rounded-lg grid place-items-center transition",
                on ? "btn-send text-[#fff]" : "text-slate-400 hover:text-[color:var(--text)] hover:bg-[var(--surface)]"
              )}
            >
              <Icon className="size-3.5" strokeWidth={2.2} />
            </button>
          );
        })}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-3 gap-2">
      {THEMES.map((t) => {
        const Icon = ICONS[t.id];
        const on = mode === t.id;
        return (
          <button
            key={t.id}
            onClick={() => setTheme(t.id)}
            aria-pressed={on}
            className={cx(
              "text-left rounded-xl p-3 transition border",
              on ? "border-violet-400/60 bg-violet-500/12 ring-1 ring-violet-400/40" : "border-[var(--border)] bg-[var(--inset)] hover:bg-[var(--surface)]"
            )}
          >
            <div className={cx("size-8 rounded-lg grid place-items-center mb-2", on ? "btn-send text-[#fff]" : "bg-[var(--surface)] text-slate-400")}>
              <Icon className="size-4" strokeWidth={2.1} />
            </div>
            <div className="text-[13px] font-semibold">{t.label}</div>
            <div className="text-[11px] text-slate-500 leading-snug mt-0.5">{t.hint}</div>
          </button>
        );
      })}
    </div>
  );
}

/** One-click cycle button (dark → light → system → dark). */
export function ThemeCycleButton() {
  const { mode, setTheme } = useTheme();
  const order: ThemeMode[] = ["dark", "light", "system"];
  const idx = order.indexOf(mode);
  const next = order[(idx + 1) % order.length];
  const Icon = ICONS[mode];
  return (
    <button
      className="btn btn-ghost btn-sm btn-icon"
      title={`Theme: ${mode} — click for ${next}`}
      aria-label={`Theme: ${mode}. Switch to ${next}`}
      onClick={() => setTheme(next)}
    >
      <Icon className="size-4" strokeWidth={2.1} />
    </button>
  );
}
