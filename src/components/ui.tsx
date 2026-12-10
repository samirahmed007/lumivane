"use client";
import { ChevronDown, Loader2, PanelBottomClose, PanelBottomOpen, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, PanelTopClose, PanelTopOpen, RotateCw, TriangleAlert, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cx } from "@/lib/client";

export function Switch({ on, onChange, disabled, title }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; title?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} title={title} aria-label={title} disabled={disabled} data-on={on} onClick={(e) => { e.stopPropagation(); onChange(!on); }} className={cx("switch", disabled && "opacity-40 pointer-events-none")} />
  );
}

export function Spinner({ className = "" }: { className?: string }) {
  return <Loader2 className={cx("animate-spin", className || "size-4")} />;
}

/** A failed data load, with the reason and one Retry button — never a spinner that never ends. */
export function LoadError({ error, onRetry, what }: { error: string; onRetry?: () => void; what?: string }) {
  return (
    <div className="grid place-items-center py-24 text-center">
      <div className="max-w-md">
        <TriangleAlert className="size-8 text-rose-300/90 mx-auto mb-3" strokeWidth={1.8} />
        <div className="font-medium">{what ? `${what} could not be loaded` : "This page could not be loaded"}</div>
        <div className="text-sm text-slate-400 mt-2 break-words">{error}</div>
        <div className="text-xs text-slate-500 mt-1">The server may be restarting or the connection was lost.</div>
        {onRetry && (
          <button type="button" className="btn btn-sm mt-5" onClick={onRetry} title="Try loading again">
            <RotateCw className="size-3.5" /> Retry
          </button>
        )}
      </div>
    </div>
  );
}

/** Premium panel edge toggle — professional panel icons per side. */
export function PanelToggle({ side, open, onClick, label, className = "" }: { side: "left" | "right" | "top" | "bottom"; open: boolean; onClick: () => void; label: string; className?: string }) {
  const Icon =
    side === "left" ? (open ? PanelLeftClose : PanelLeftOpen)
    : side === "right" ? (open ? PanelRightClose : PanelRightOpen)
    : side === "top" ? (open ? PanelTopClose : PanelTopOpen)
    : open ? PanelBottomClose : PanelBottomOpen;
  return (
    <button type="button" onClick={onClick} title={`${open ? "Collapse" : "Expand"} ${label}`} aria-label={`${open ? "Collapse" : "Expand"} ${label}`} className={cx("ptoggle", className)}>
      <Icon className="size-4" strokeWidth={2.1} />
    </button>
  );
}

/** Header control for an inline side panel — exactly one button per panel; its icon shows the action it will perform. */
export function PanelButton({ side, open, onClick, label, className = "", children }: { side: "left" | "right" | "top" | "bottom"; open: boolean; onClick: () => void; label: string; className?: string; children?: ReactNode }) {
  const Icon =
    side === "left" ? (open ? PanelLeftClose : PanelLeftOpen)
    : side === "right" ? (open ? PanelRightClose : PanelRightOpen)
    : side === "top" ? (open ? PanelTopClose : PanelTopOpen)
    : open ? PanelBottomClose : PanelBottomOpen;
  const text = `${open ? "Collapse" : "Expand"} ${label}`;
  return (
    <button type="button" onClick={onClick} title={text} aria-label={text} aria-expanded={open} className={cx("btn btn-ghost shrink-0", children ? "btn-sm" : "btn-icon", className)}>
      <Icon className="size-[18px]" strokeWidth={2.1} />
      {children}
    </button>
  );
}

/** Single rotating chevron — the one icon every inline collapse/expand control uses. */
export function Chevron({ open, className = "size-4" }: { open: boolean; className?: string }) {
  return <ChevronDown className={cx(className, "transition-transform duration-200 shrink-0", open && "rotate-180")} strokeWidth={2.2} aria-hidden="true" />;
}

/** Inline expand/collapse control (code blocks, sections, galleries). */
export function ExpandToggle({ open, onClick, label, className = "" }: { open: boolean; onClick: () => void; label: string; className?: string }) {
  return (
    <button type="button" onClick={onClick} title={label} aria-label={label} aria-expanded={open} className={cx("btn btn-ghost btn-sm", className)}>
      <Chevron open={open} className="size-3.5" />
      <span>{label}</span>
    </button>
  );
}

export function Modal({ open, onClose, title, children, wide, footer }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const f = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-0 sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <div className={cx("relative menu fade-up w-full max-h-[92dvh] flex flex-col rounded-b-none sm:rounded-b-2xl", wide ? "sm:max-w-3xl" : "sm:max-w-lg")}>
        <div className="flex items-center gap-3 px-5 pt-4 pb-3">
          <div className="font-semibold text-[15px] flex-1 truncate">{title}</div>
          <button className="btn btn-ghost btn-icon btn-sm" onClick={onClose} aria-label="Close"><X className="size-4" /></button>
        </div>
        <div className="px-5 pb-5 overflow-y-auto min-h-0 flex-1">{children}</div>
        {footer && <div className="px-5 py-3 flex justify-end gap-2 bg-white/[.03] rounded-b-2xl">{footer}</div>}
      </div>
    </div>
  );
}

export function Popover({ trigger, children, align = "left", up = false, width = "w-72", open: ctl, setOpen: setCtl }: { trigger: (o: { open: boolean; toggle: () => void }) => ReactNode; children: (close: () => void) => ReactNode; align?: "left" | "right"; up?: boolean; width?: string; open?: boolean; setOpen?: (v: boolean) => void }) {
  const [own, setOwn] = useState(false);
  const open = ctl ?? own;
  const setOpen = setCtl ?? setOwn;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const f = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", f);
    window.addEventListener("keydown", k);
    return () => {
      document.removeEventListener("mousedown", f);
      window.removeEventListener("keydown", k);
    };
  }, [open, setOpen]);
  return (
    <div ref={ref} className="relative inline-block">
      {trigger({ open, toggle: () => setOpen(!open) })}
      {open && (
        <div className={cx("menu fade-up absolute z-50 p-1.5", width, up ? "bottom-full mb-2" : "top-full mt-2", align === "right" ? "right-0" : "left-0")}>{children(() => setOpen(false))}</div>
      )}
    </div>
  );
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="grid place-items-center text-center py-14 px-6">
      <div className="size-14 rounded-2xl bg-white/[.05] grid place-items-center text-slate-400 mb-4">{icon}</div>
      <div className="font-semibold">{title}</div>
      <div className="text-sm text-slate-400 mt-1 max-w-sm">{children}</div>
    </div>
  );
}

export function PageHeader({ title, sub, icon, children }: { title: string; sub?: string; icon?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 mb-6">
      {icon && <div className="size-11 rounded-2xl grid place-items-center bg-gradient-to-br from-violet-500/25 to-cyan-400/15 text-violet-200 ring-1 ring-white/10">{icon}</div>}
      <div className="min-w-0 flex-1">
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">{title}</h1>
        {sub && <p className="text-sm text-slate-400 mt-0.5">{sub}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export function Field({ label, children, hint, className = "" }: { label: string; children: ReactNode; hint?: string; className?: string }) {
  return (
    <div className={className}>
      <label className="lbl">{label}</label>
      {children}
      {hint && <div className="text-[11px] text-slate-500 mt-1">{hint}</div>}
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange, className = "" }: { tabs: { id: T; label: ReactNode; title?: string }[]; value: T; onChange: (v: T) => void; className?: string }) {
  return (
    <div role="tablist" className={cx("tabbar max-w-full overflow-x-auto", className)}>
      {tabs.map((t) => (
        // title names icon-only tabs for screen readers and shows as a tooltip
        <button key={t.id} type="button" role="tab" aria-selected={value === t.id} aria-label={t.title} title={t.title} onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Logo({ size = 32 }: { size?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/icon.svg" alt="Lumivane" width={size} height={size} className="rounded-[28%] shadow-[0_6px_20px_-6px_rgba(124,108,255,.8)]" />
  );
}
