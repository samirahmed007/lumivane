#!/usr/bin/env python3
"""Playground: chat history becomes an inline, fully collapsible panel (same 768px
breakpoint as the main sidebar, so it can never cover it); one panel button per panel."""
import pathlib

p = pathlib.Path("/home/z/my-project/src/components/pages/Playground.tsx")
s = p.read_text(encoding="utf-8")


def rep(old, new, count=1):
    global s
    assert s.count(old) == count, (old[:80], s.count(old))
    s = s.replace(old, new)


rep('import { Logo, PanelToggle } from "../ui";', 'import { Logo, PanelButton } from "../ui";')
rep('  const mobile = useIsMobile(900);', '  const mobile = useIsMobile();')
rep('''    const next = msgs.filter((_, k) => k !== i);
    await api(`/chats/${id}`, { method: "PUT", body: { messages: next } });
    setMsgs(next);
  };
  const onFeedback = async (i: number, v: "good" | "bad" | null) => {
    const id = chatIdRef.current;
    if (!id) return;
    const next = msgs.map((m, k) => (k === i ? { ...m, feedback: v ?? undefined } : m));
    setMsgs(next);
    void api(`/chats/${id}`, { method: "PUT", body: { messages: next }, silent: true }).catch(() => undefined);
    if (v === "good") toast("Thanks — marked as a good response");
    else if (v === "bad") toast("Thanks — marked as a bad response");
  };''',
'''    const next = msgsRef.current.filter((_, k) => k !== i);
    await api(`/chats/${id}`, { method: "PUT", body: { messages: next } });
    setMsgs(next);
  };
  const onFeedback = async (i: number, v: "good" | "bad" | null, note?: string) => {
    const id = chatIdRef.current;
    if (!id) return;
    // read the latest messages from the ref: the row may call this while a run is streaming
    const next = msgsRef.current.map((m, k) => (k === i ? { ...m, feedback: v ?? undefined, feedbackNote: v ? note ?? m.feedbackNote : undefined } : m));
    setMsgs(next);
    void api(`/chats/${id}`, { method: "PUT", body: { messages: next }, silent: true }).catch(() => undefined);
    if (v === "good") toast("Thanks — marked as a good response");
    else if (v === "bad") toast("Thanks — this feedback helps improve the responses");
  };''')

rep('''    <div className="h-full flex flex-col bg-[var(--panel)] min-w-0">
      <div className="flex items-center gap-2 px-3 h-14 shrink-0">''',
    '''    <div className="h-full flex flex-col bg-[var(--panel)] min-w-0 w-full" style={{ minWidth: 220 }}>''')
# the header line was consumed above: restore it right after the container opening
rep('''    <div className="h-full flex flex-col bg-[var(--panel)] min-w-0 w-full" style={{ minWidth: 220 }}>
        <History className="size-4 text-violet-300" />''',
    '''    <div className="h-full flex flex-col bg-[var(--panel)] min-w-0 w-full" style={{ minWidth: 220 }}>
      <div className="flex items-center gap-2 px-3 h-14 shrink-0">
        <History className="size-4 text-violet-300" />''')

rep('''        {!mobile && showHist && (
          <aside style={{ width: hw }} className="relative shrink-0 shadow-[1px_0_0_var(--line)]">
            {HistoryPanel}
            <div onPointerDown={dHist} className={cx("absolute top-0 bottom-0 -right-[3px] w-[6px] z-20 resize-h grip", aHist && "active")} />
            <PanelToggle side="left" open onClick={() => setHistOpen(false)} label="chat history" className="absolute -right-3 top-[76px] z-30" />
          </aside>
        )}
        {mobile && histM && (
          <div className="fixed inset-0 z-[60]"><div className="absolute inset-0 bg-black/70" onClick={() => setHistM(false)} /><div className="absolute left-0 top-0 bottom-0 w-[88%] max-w-sm fade-up">{HistoryPanel}</div></div>
        )}''',
'''        {/* chat history: an inline panel on desktop (pushes the conversation, never covers the main sidebar);
            collapsed = width 0 and inert. Phones get a drawer, like the main menu does. */}
        {!mobile && (
          <aside
            style={{ width: histOpen ? hw : 0, maxWidth: histOpen ? "min(38%, 460px)" : 0 }}
            inert={!histOpen}
            aria-hidden={!histOpen}
            className={cx("relative shrink-0 overflow-hidden ease-out", histOpen ? "shadow-[1px_0_0_var(--line)]" : "pointer-events-none", !aHist && "transition-[width] duration-200")}
          >
            {HistoryPanel}
            <div onPointerDown={dHist} className={cx("absolute top-0 bottom-0 right-0 w-[6px] cursor-col-resize touch-none", aHist && "active")}>
              <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[3px] rounded-full transition-colors hover:bg-violet-400/40" />
            </div>
          </aside>
        )}
        {mobile && histM && (
          <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label="Chat history">
            <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setHistM(false)} />
            <div className="absolute left-0 top-0 bottom-0 w-[88%] max-w-sm fade-up">{HistoryPanel}</div>
          </div>
        )}''')

rep('''            {(mobile || !histOpen) && (
              <button className="btn btn-ghost btn-icon" onClick={() => (mobile ? setHistM(true) : setHistOpen(true))} title="Chat history"><History className="size-[18px]" /></button>
            )}''',
'''            {mobile ? (
              <button className="btn btn-ghost btn-icon" onClick={() => setHistM(true)} title="Chat history" aria-label="Chat history"><History className="size-[18px]" /></button>
            ) : (
              <PanelButton side="left" open={histOpen} onClick={() => setHistOpen(!histOpen)} label="chat history" />
            )}''')

rep('''            <button className={cx("btn btn-icon", wsOpen ? "bg-violet-500/25 text-violet-200" : "btn-ghost")} title="Workspace" onClick={() => setWsOpen(!wsOpen)}><FolderTree className="size-[18px]" /></button>
          </header>''',
'''            <PanelButton side="right" open={wsOpen} onClick={() => setWsOpen(!wsOpen)} label="workspace" className={cx(wsOpen && "bg-violet-500/20 text-[color:var(--on-tint)]")}>
              <span className="hidden lg:inline">Workspace</span>
            </PanelButton>
          </header>''')

rep('''          {!wsOpen && !mobile && <PanelToggle side="right" open={false} onClick={() => setWsOpen(true)} label="workspace" className="absolute right-2 top-[76px] z-30" />}
        </section>''', '''        </section>''')
rep('''            <div onPointerDown={dWs} className={cx("absolute top-0 bottom-0 -left-[3px] w-[6px] z-20 resize-h grip", aWs && "active")} />
            <PanelToggle side="right" open onClick={() => setWsOpen(false)} label="workspace" className="absolute -left-3 top-[76px] z-30" />''',
'''            <div onPointerDown={dWs} className={cx("absolute top-0 bottom-0 left-0 w-[6px] z-20 cursor-col-resize touch-none", aWs && "active")}>
              <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[3px] rounded-full transition-colors hover:bg-violet-400/40" />
            </div>''')
rep('''  const showHist = mobile ? histM : histOpen;
''', '')
p.write_text(s, encoding="utf-8")
print("patched playground")
