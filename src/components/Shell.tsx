"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Boxes, Bug, Clapperboard, Copy, Download, Gauge, Info, KeyRound, LayoutDashboard, Menu, MessagesSquare, Network, PanelBottomClose, PanelBottomOpen, Puzzle, Settings, Sparkles, Terminal, Trash2, X, Plug } from "lucide-react";
import { api, bus, clearLogState, copyText, cx, pushLogs, useIsMobile, useLocal, useLogs, useResize, type Toast } from "@/lib/client";
import { APP_AUTHOR, APP_NAME, APP_VERSION } from "@/lib/version";
import { Logo, PanelToggle } from "./ui";
import { ThemeCycleButton, ThemePicker } from "./ThemeSwitch";
import type { LogEntry } from "@/lib/types";

const NAV = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/playground", label: "Playground", icon: MessagesSquare },
  { href: "/studio", label: "Media Studio", icon: Clapperboard },
  { href: "/providers", label: "Providers", icon: Boxes },
  { href: "/routing", label: "Routing & Combos", icon: Network },
  { href: "/gateway", label: "API Keys", icon: KeyRound },
  { href: "/mcp", label: "MCP", icon: Plug },
  { href: "/skills", label: "Skills", icon: Puzzle },
  { href: "/settings", label: "Settings", icon: Settings },
  { href: "/about", label: "About", icon: Info },
];

interface BIPEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
}

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const mobile = useIsMobile();
  const [collapsed, setCollapsed] = useLocal("sidebar-collapsed", false);
  const [drawer, setDrawer] = useState(false);
  const [logOpen, setLogOpen] = useLocal("log-open", false);
  const [logH, setLogH] = useLocal("log-h", 230);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [install, setInstall] = useState<BIPEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const lastServer = useRef(0);

  useEffect(() => setDrawer(false), [path]);

  // PWA
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    } else if (process.env.NODE_ENV !== "production" && "serviceWorker" in navigator) {
      // Dev: drop any previously installed worker so hot reloads are never served stale.
      navigator.serviceWorker.getRegistrations?.().then((rs) => rs.forEach((r) => void r.unregister())).catch(() => undefined);
    }
    const bip = (e: Event) => {
      e.preventDefault();
      setInstall(e as BIPEvent);
    };
    const ins = () => {
      setInstalled(true);
      setInstall(null);
    };
    window.addEventListener("beforeinstallprompt", bip);
    window.addEventListener("appinstalled", ins);
    if (window.matchMedia("(display-mode: standalone)").matches) setInstalled(true);
    return () => {
      window.removeEventListener("beforeinstallprompt", bip);
      window.removeEventListener("appinstalled", ins);
    };
  }, []);
  const doInstall = async () => {
    if (!install) return;
    await install.prompt();
    const r = await install.userChoice;
    if (r.outcome === "accepted") setInstalled(true);
    setInstall(null);
  };

  // toasts
  useEffect(() => {
    const f = (e: Event) => {
      const t = (e as CustomEvent<Toast>).detail;
      setToasts((x) => [...x, t]);
      setTimeout(() => setToasts((x) => x.filter((y) => y.id !== t.id)), 3200);
    };
    bus.addEventListener("toast", f);
    return () => bus.removeEventListener("toast", f);
  }, []);

  // server log polling + auto-open on error
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const r = await api<{ logs: LogEntry[] }>(`/logs?since=${lastServer.current}`, { silent: true });
        if (r.logs.length) {
          lastServer.current = r.logs[r.logs.length - 1].id;
          pushLogs(r.logs);
        }
      } catch { /* offline */ }
      if (!stop) setTimeout(tick, 2200);
    };
    void tick();
    return () => {
      stop = true;
    };
  }, []);
  useEffect(() => {
    const f = () => setLogOpen(true);
    bus.addEventListener("log-error", f);
    return () => bus.removeEventListener("log-error", f);
  }, [setLogOpen]);
  // window-level runtime errors
  useEffect(() => {
    const onErr = (e: ErrorEvent) => pushLogs([{ id: Date.now() * 1000 + Math.floor(Math.random() * 999), ts: Date.now(), level: "error", source: "ui", message: e.message, detail: e.error?.stack }]);
    const onRej = (e: PromiseRejectionEvent) => pushLogs([{ id: Date.now() * 1000 + Math.floor(Math.random() * 999), ts: Date.now(), level: "error", source: "ui", message: `Unhandled rejection: ${e.reason?.message || e.reason}`, detail: e.reason?.stack }]);
    window.addEventListener("error", onErr);
    window.addEventListener("unhandledrejection", onRej);
    return () => {
      window.removeEventListener("error", onErr);
      window.removeEventListener("unhandledrejection", onRej);
    };
  }, []);

  const sidebarW = collapsed ? 68 : 236;
  const Nav = ({ compact }: { compact: boolean }) => (
    <nav className="flex-1 overflow-y-auto px-3 py-2 space-y-1">
      {NAV.map((n) => {
        const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
        return (
          <Link key={n.href} href={n.href} title={n.label} className={cx("group flex items-center gap-3 h-10 rounded-xl px-3 text-[13px] font-medium transition relative", active ? "bg-gradient-to-r from-violet-500/20 to-cyan-400/5 text-[color:var(--on-tint)]" : "text-slate-400 hover:text-[color:var(--text)] hover:bg-white/[.05]", compact && "justify-center px-0")}>
            {active && <span className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r bg-gradient-to-b from-violet-400 to-cyan-300" />}
            <n.icon className={cx("size-[18px] shrink-0", active && "text-violet-300")} />
            {!compact && <span className="truncate">{n.label}</span>}
          </Link>
        );
      })}
    </nav>
  );
  const Brand = ({ compact }: { compact: boolean }) => (
    <div className={cx("flex items-center gap-3 h-16 px-4", compact && "justify-center px-0")}>
      <Logo size={compact ? 34 : 36} />
      {!compact && (
        <div className="leading-tight min-w-0">
          <div className="font-semibold tracking-tight text-[15px] gradient-text">{APP_NAME}</div>
          <div className="text-[10px] text-slate-500 truncate">AI Gateway · Agent Studio</div>
        </div>
      )}
    </div>
  );
  const InstallBtn = ({ compact }: { compact: boolean }) =>
    install && !installed ? (
      <button onClick={doInstall} className={cx("btn btn-primary mx-3 mb-3", compact && "mx-auto w-10 px-0")} title="Install app">
        <Download className="size-4" />
        {!compact && "Install app"}
      </button>
    ) : null;

  return (
    <div className="h-dvh flex flex-col overflow-hidden bg-[var(--bg)]">
      <div className="flex flex-1 min-h-0 relative">
        {/* desktop sidebar */}
        {!mobile && (
          <aside style={{ width: sidebarW }} className="relative shrink-0 flex flex-col bg-[var(--panel)] transition-[width] duration-200 shadow-[1px_0_0_var(--line)]">
            <Brand compact={collapsed} />
            <Nav compact={collapsed} />
            <InstallBtn compact={collapsed} />
            <div className={cx("px-4 pb-2 flex items-center gap-2", collapsed && "px-0 justify-center")}>
              {collapsed ? (
                <ThemeCycleButton />
              ) : (
                <>
                  <ThemePicker compact />
                  <span className="text-[10.5px] text-slate-500">Theme</span>
                </>
              )}
            </div>
            {!collapsed && (
              <div className="px-4 pb-3 text-[10px] leading-relaxed text-slate-500">
                v{APP_VERSION} · Built by <span className="text-slate-300">{APP_AUTHOR}</span>
              </div>
            )}
            <PanelToggle side="left" open={!collapsed} onClick={() => setCollapsed(!collapsed)} label="sidebar" className="absolute -right-[13px] top-[72px] z-30" />
          </aside>
        )}
        {/* mobile drawer */}
        {mobile && drawer && (
          <div className="fixed inset-0 z-[70]">
            <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setDrawer(false)} />
            <aside className="absolute left-0 top-0 bottom-0 w-[270px] flex flex-col bg-[var(--panel)] fade-up shadow-2xl">
              <div className="flex items-center"><Brand compact={false} /><button className="btn btn-ghost btn-icon ml-auto mr-3" onClick={() => setDrawer(false)}><X className="size-4" /></button></div>
              <Nav compact={false} />
              <InstallBtn compact={false} />
              <div className="px-4 pb-4 text-[10px] text-slate-500">v{APP_VERSION} · by {APP_AUTHOR}</div>
            </aside>
          </div>
        )}
        <div className="flex-1 min-w-0 flex flex-col">
          {mobile && (
            <header className="h-12 shrink-0 flex items-center gap-2 px-3 bg-[var(--panel)] shadow-[0_1px_0_var(--line)]">
              <button className="btn btn-ghost btn-icon" onClick={() => setDrawer(true)} aria-label="Menu"><Menu className="size-5" /></button>
              <Logo size={26} />
              <span className="font-semibold gradient-text">{APP_NAME}</span>
              <span className="text-xs text-slate-500 ml-1 truncate">{NAV.find((n) => (n.href === "/" ? path === "/" : path.startsWith(n.href)))?.label}</span>
            </header>
          )}
          <main className="flex-1 min-h-0 min-w-0 relative overflow-hidden">{children}</main>
        </div>
      </div>
      <LogPanel open={logOpen} setOpen={setLogOpen} height={logH} setHeight={setLogH} />
      <div className="fixed z-[90] bottom-12 right-4 flex flex-col gap-2 items-end pointer-events-none">
        {toasts.map((t) => (
          <div key={t.id} className={cx("fade-up menu px-4 py-2.5 text-sm pointer-events-auto max-w-sm", t.kind === "err" && "text-rose-300", t.kind === "ok" && "text-emerald-200")}>
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}

function LogPanel({ open, setOpen, height, setHeight }: { open: boolean; setOpen: (v: boolean) => void; height: number; setHeight: (n: number) => void }) {
  const logs = useLogs();
  const [filter, setFilter] = useState<"all" | "error" | "warn" | "info">("all");
  const box = useRef<HTMLDivElement>(null);
  const { onDown, active } = useResize("y", height, setHeight, 120, 640, true);
  const errors = logs.filter((l) => l.level === "error").length;
  const warns = logs.filter((l) => l.level === "warn").length;
  const shown = logs.filter((l) => filter === "all" || l.level === filter);
  const last = logs[logs.length - 1];
  useEffect(() => {
    if (open && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [logs.length, open, filter]);
  const copyAll = useCallback(() => copyText(shown.map((l) => `[${new Date(l.ts).toISOString()}] ${l.level.toUpperCase()} ${l.source}: ${l.message}${l.detail ? "\n" + l.detail : ""}`).join("\n\n"), "Log copied"), [shown]);
  const clear = async () => {
    clearLogState();
    await api("/logs", { method: "DELETE", silent: true }).catch(() => undefined);
  };
  return (
    <div className="shrink-0 bg-[var(--editor-bg)] shadow-[0_-1px_0_var(--line)] relative">
      {open && (
        <>
          <div onPointerDown={onDown} className={cx("absolute -top-1 left-0 right-0 h-2 resize-v grip-h z-20", active && "active")} />
          <div style={{ height }} className="flex flex-col">
            <div className="flex items-center gap-2 px-3 h-10 shrink-0 bg-white/[.025]">
              <Terminal className="size-4 text-violet-300" />
              <span className="text-xs font-semibold">Log</span>
              <div className="flex gap-1 ml-2">
                {(["all", "error", "warn", "info"] as const).map((f) => (
                  <button key={f} onClick={() => setFilter(f)} className={cx("px-2 h-6 rounded-md text-[11px] capitalize", filter === f ? "bg-white/[.12] text-[color:var(--text)]" : "text-slate-400 hover:bg-white/[.06]")}>
                    {f}
                    {f === "error" && errors > 0 ? ` ${errors}` : ""}
                    {f === "warn" && warns > 0 ? ` ${warns}` : ""}
                  </button>
                ))}
              </div>
              <div className="flex-1" />
              <button className="btn btn-ghost btn-sm" onClick={copyAll}><Copy className="size-3.5" /> Copy</button>
              <button className="btn btn-ghost btn-sm" onClick={clear}><Trash2 className="size-3.5" /> Clear</button>
              <button className="btn btn-ghost btn-sm btn-icon" onClick={() => setOpen(false)} aria-label="Close log panel" title="Close log panel"><PanelBottomClose className="size-4" strokeWidth={2.1} /></button>
            </div>
            <div ref={box} className="flex-1 overflow-y-auto px-3 py-2 space-y-1 font-mono text-[11.5px]">
              {shown.length === 0 && <div className="text-slate-500 py-6 text-center font-sans text-xs">No log entries. Errors from providers, tools and the gateway appear here with reasons.</div>}
              {shown.map((l) => (
                <details key={l.id} className="group rounded-lg hover:bg-white/[.03]" open={l.level === "error" && l.id === last?.id}>
                  <summary className="flex gap-2 items-start px-2 py-1">
                    <span className="text-slate-600 shrink-0">{new Date(l.ts).toLocaleTimeString()}</span>
                    <span className={cx("badge shrink-0 uppercase", l.level === "error" && "badge-err", l.level === "warn" && "badge-warn", l.level === "info" && "badge-cy")}>{l.level}</span>
                    <span className="text-slate-500 shrink-0">{l.source}</span>
                    <span className={cx("break-words min-w-0", l.level === "error" ? "text-rose-200" : l.level === "warn" ? "text-amber-200" : "text-slate-300")}>{l.message}</span>
                  </summary>
                  {l.detail && <pre className="ml-6 mb-1 p-2 rounded-lg bg-black/40 text-slate-400 whitespace-pre-wrap break-words max-h-52 overflow-auto">{l.detail}</pre>}
                </details>
              ))}
            </div>
          </div>
        </>
      )}
      <div className="h-8 flex items-center gap-3 px-3 text-[11px] text-slate-400 safe-b">
        <button onClick={() => setOpen(!open)} className="flex items-center gap-2 h-6 px-2.5 rounded-lg hover:bg-white/[.07] transition font-medium text-slate-300">
          <Bug className="size-3.5" /> Logs
          {errors > 0 && <span className="badge badge-err">{errors} error{errors > 1 ? "s" : ""}</span>}
          {warns > 0 && <span className="badge badge-warn hidden sm:inline-flex">{warns} warn</span>}
          {open ? <PanelBottomClose className="size-3.5" strokeWidth={2.1} /> : <PanelBottomOpen className="size-3.5" strokeWidth={2.1} />}
        </button>
        <span className="truncate flex-1 hidden sm:block text-slate-500">{last ? `${last.source}: ${last.message}` : "Ready"}</span>
        <span className="hidden md:flex items-center gap-1.5 text-slate-500 ml-auto shrink-0"><Sparkles className="size-3 text-violet-300" /> {APP_NAME} v{APP_VERSION} · by {APP_AUTHOR}</span>
        <Gauge className="size-3.5 text-emerald-400 shrink-0 ml-auto md:ml-0" />
      </div>
    </div>
  );
}

export function PageShell({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="h-full overflow-y-auto aurora">
      <div className={cx("mx-auto px-4 sm:px-8 py-6 sm:py-8", wide ? "max-w-[1400px]" : "max-w-6xl")}>{children}</div>
    </div>
  );
}
