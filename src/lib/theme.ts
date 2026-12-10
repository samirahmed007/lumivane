"use client";
import { useCallback, useSyncExternalStore } from "react";

export type ThemeMode = "dark" | "light" | "system";
export const THEME_KEY = "lumivane-theme";

export const THEMES: { id: ThemeMode; label: string; hint: string }[] = [
  { id: "dark", label: "Dark", hint: "Lumivane's signature dark look" },
  { id: "light", label: "Light", hint: "Bright surfaces for daylight work" },
  { id: "system", label: "System", hint: "Follow your operating system" },
];

function systemPrefersLight(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(prefers-color-scheme: light)").matches ?? false;
}

/** Resolve a mode into the theme actually applied right now. */
export function resolveTheme(mode: ThemeMode): "dark" | "light" {
  if (mode === "system") return systemPrefersLight() ? "light" : "dark";
  return mode;
}

/** Apply a theme to the document root. Safe to call before hydration. */
export function applyTheme(mode: ThemeMode): "dark" | "light" {
  const resolved = resolveTheme(mode);
  if (typeof document !== "undefined") {
    const el = document.documentElement;
    el.dataset.theme = resolved;
    el.dataset.themeMode = mode;
    el.style.colorScheme = resolved;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", resolved === "light" ? "#f3f5fa" : "#090a0f");
  }
  return resolved;
}

export function readTheme(): ThemeMode {
  if (typeof window === "undefined") return "dark";
  const v = (localStorage.getItem(THEME_KEY) || "").toLowerCase();
  return v === "light" || v === "system" || v === "dark" ? (v as ThemeMode) : "dark";
}

const subscribers = new Set<() => void>();
const notify = () => subscribers.forEach((fn) => fn());

/* Keeps every reader of the theme in step: this tab, other tabs (storage event) and the OS
   setting while in "system" mode. The document root is updated here as well. */
function subscribeTheme(notifyChange: () => void) {
  subscribers.add(notifyChange);
  const mq = window.matchMedia?.("(prefers-color-scheme: light)");
  const onSystem = () => {
    if (readTheme() !== "system") return;
    applyTheme("system");
    notifyChange();
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key !== THEME_KEY) return;
    applyTheme(readTheme());
    notifyChange();
  };
  mq?.addEventListener?.("change", onSystem);
  window.addEventListener("storage", onStorage);
  return () => {
    subscribers.delete(notifyChange);
    mq?.removeEventListener?.("change", onSystem);
    window.removeEventListener("storage", onStorage);
  };
}
const readMode = () => readTheme();
const readResolved = () => resolveTheme(readTheme());
/* The server always renders the default dark theme; the saved choice is read right after
   hydration, so the first client render matches the HTML instead of reporting a mismatch. */
const serverMode = (): ThemeMode => "dark";
const serverResolved = (): "dark" | "light" => "dark";

/**
 * Theme state that stays in sync with the OS when in "system" mode and with
 * other tabs via the storage event.
 */
export function useTheme() {
  const mode = useSyncExternalStore(subscribeTheme, readMode, serverMode);
  const resolved = useSyncExternalStore(subscribeTheme, readResolved, serverResolved);

  const setTheme = useCallback((next: ThemeMode) => {
    localStorage.setItem(THEME_KEY, next);
    applyTheme(next);
    notify();
  }, []);

  return { mode, resolved, setTheme };
}

/**
 * Runs before first paint so the page never flashes the wrong theme.
 * Injected by the root layout.
 */
export const THEME_BOOTSTRAP = `(function(){try{var m=localStorage.getItem("${THEME_KEY}")||"dark";if(m!=="light"&&m!=="system"&&m!=="dark")m="dark";var l=m==="system"?(window.matchMedia&&window.matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"):m;var e=document.documentElement;e.dataset.theme=l;e.dataset.themeMode=m;e.style.colorScheme=l;var t=document.querySelector('meta[name="theme-color"]');if(t)t.setAttribute("content",l==="light"?"#f3f5fa":"#090a0f");}catch(e){}})();`;
