#!/usr/bin/env python3
"""Workspace: Monaco follows the app theme, theme-safe surfaces, one terminal toggle, a11y labels."""
import pathlib

p = pathlib.Path("/home/z/my-project/src/components/playground/Workspace.tsx")
s = p.read_text(encoding="utf-8")


def rep(old, new, count=1):
    global s
    assert s.count(old) == count, (old[:80], s.count(old))
    s = s.replace(old, new)


rep('Rocket, Save, Search, SquareTerminal, Trash2, Upload, X, Radio, Eraser, CornerDownLeft, ArrowUp } from "lucide-react";',
    'Rocket, Save, Search, SquareTerminal, Trash2, Upload, X, Radio, Eraser, CornerDownLeft, ArrowUp, PanelBottomOpen } from "lucide-react";')
rep('import { Modal, PanelToggle, Spinner, Tabs } from "../ui";', 'import { Modal, PanelButton, Spinner, Tabs } from "../ui";\nimport { useTheme } from "@/lib/theme";')

# Monaco: both themes registered up-front, the active one follows the app theme
rep('''const Monaco = dynamic(''', '''const MONACO_DARK = { base: "vs-dark", inherit: true, rules: [], colors: { "editor.background": "#0b0d13", "editorGutter.background": "#0b0d13", "editor.lineHighlightBackground": "#ffffff0a" } } as const;
const MONACO_LIGHT = { base: "vs", inherit: true, rules: [], colors: { "editor.background": "#ffffff", "editorGutter.background": "#ffffff", "editor.lineHighlightBackground": "#0f172a0a", "editor.selectionBackground": "#6d5af533", "editorCursor.foreground": "#6d5af5" } } as const;
const Monaco = dynamic(''')

rep('''function TerminalPanel({ pid, running }: { pid: string; running: boolean }) {''',
    '''function TerminalPanel({ pid, running, onCollapse }: { pid: string; running: boolean; onCollapse: () => void }) {''')
rep('''        <button className="btn btn-ghost btn-sm btn-icon" title="Copy output" onClick={() => copyText(buf.replace(/\\x1b\\[[0-9;]*m/g, ""))}><Download className="size-3.5 rotate-180" /></button>
      </div>''',
    '''        <button className="btn btn-ghost btn-sm btn-icon" title="Copy output" aria-label="Copy terminal output" onClick={() => copyText(buf.replace(/\\x1b\\[[0-9;]*m/g, ""))}><Download className="size-3.5 rotate-180" /></button>
        <PanelButton side="bottom" open onClick={onCollapse} label="terminal" className="btn-sm btn-icon" />
      </div>''')
rep('''<button onClick={() => api(`/terminal/${pid}/kill`, { method: "POST", body: { pid: p.pid } })} className="hover:text-[color:var(--text)]"><X className="size-3" /></button>''',
    '''<button onClick={() => api(`/terminal/${pid}/kill`, { method: "POST", body: { pid: p.pid } })} className="hover:text-[color:var(--text)]" aria-label={`Stop process ${p.pid}`} title="Stop process"><X className="size-3" /></button>''')
rep('''<button className="btn btn-ghost btn-sm btn-icon" title="Clear" onClick={() => { setBuf("");''',
    '''<button className="btn btn-ghost btn-sm btn-icon" title="Clear" aria-label="Clear terminal" onClick={() => { setBuf("");''')

rep('''  const [termOpen, setTermOpen] = useLocal("term-open", true);''',
    '''  const [termOpen, setTermOpen] = useLocal("term-open", true);
  const { resolved } = useTheme();''')

rep('''<button className="opacity-0 group-hover:opacity-100 text-slate-500 hover:text-rose-300" onClick={(ev) => { ev.stopPropagation(); void del(e.path); }}><Trash2 className="size-3" /></button>''',
    '''<button className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-slate-500 hover:text-rose-300 p-1 rounded" aria-label={`Delete ${e.name}`} title="Delete" onClick={(ev) => { ev.stopPropagation(); void del(e.path); }}><Trash2 className="size-3" /></button>''')
rep('''<button onClick={(e) => { e.stopPropagation(); closeTab(p); }} className="opacity-0 group-hover:opacity-100 hover:text-[color:var(--text)]"><X className="size-3" /></button>''',
    '''<button onClick={(e) => { e.stopPropagation(); closeTab(p); }} aria-label={`Close tab ${p.split("/").pop()}`} title="Close tab" className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-[color:var(--text)] p-1 rounded"><X className="size-3" /></button>''')
rep('''<button className="btn btn-ghost btn-sm btn-icon mx-1" onClick={() => setShowTree(!showTree)} title="Toggle file tree"><FolderTree className="size-3.5" /></button>''',
    '''<button className="btn btn-ghost btn-sm btn-icon mx-1" onClick={() => setShowTree(!showTree)} title="Toggle file tree" aria-label="Toggle file tree" aria-expanded={showTree}><FolderTree className="size-3.5" /></button>''')
rep('''                        theme="lumivane"''', '''                        theme={resolved === "light" ? "lumivane-light" : "lumivane"}''')
rep('''beforeMount={(m) => m.editor.defineTheme("lumivane", { base: "vs-dark", inherit: true, rules: [], colors: { "editor.background": "#0b0d13", "editorGutter.background": "#0b0d13", "editor.lineHighlightBackground": "#ffffff0a" } })}''',
    '''beforeMount={(m) => {
                          m.editor.defineTheme("lumivane", MONACO_DARK);
                          m.editor.defineTheme("lumivane-light", MONACO_LIGHT);
                        }}''')
rep('''className="w-full h-full rounded-xl bg-white" sandbox''', '''className="w-full h-full rounded-xl bg-[#fff]" sandbox''')
rep('''<div className="shrink-0 max-h-56 overflow-auto border-b border-white/[.06] bg-black/20">''',
    '''<div className="shrink-0 max-h-56 overflow-auto border-b border-white/[.06] bg-[var(--inset)]">''')
rep('''<button className="btn btn-sm btn-icon" onClick={() => setPvKey((k) => k + 1)}><RefreshCw className="size-3.5" /></button>
                  <a className="btn btn-sm btn-icon" href={pvUrl} target="_blank" rel="noreferrer"><ExternalLink className="size-3.5" /></a>''',
    '''<button className="btn btn-sm btn-icon" title="Reload preview" aria-label="Reload preview" onClick={() => setPvKey((k) => k + 1)}><RefreshCw className="size-3.5" /></button>
                  <a className="btn btn-sm btn-icon" title="Open preview in a new tab" aria-label="Open preview in a new tab" href={pvUrl} target="_blank" rel="noreferrer"><ExternalLink className="size-3.5" /></a>''')
rep('''<button className="btn btn-ghost btn-sm btn-icon" title="Refresh" onClick={() => { void refreshAll(); setPvKey((k) => k + 1); }}><RefreshCw className="size-3.5" /></button>''',
    '''<button className="btn btn-ghost btn-sm btn-icon" title="Refresh" aria-label="Refresh workspace" onClick={() => { void refreshAll(); setPvKey((k) => k + 1); }}><RefreshCw className="size-3.5" /></button>''')
rep('''<button className="btn btn-ghost btn-sm btn-icon" title="Upload files / archives" onClick={async () => { await ensureProject(); up.current?.click(); }}><Upload className="size-3.5" /></button>''',
    '''<button className="btn btn-ghost btn-sm btn-icon" title="Upload files / archives" aria-label="Upload files or archives" onClick={async () => { await ensureProject(); up.current?.click(); }}><Upload className="size-3.5" /></button>''')
rep('''<button className="btn btn-ghost btn-sm btn-icon" title="Open local folder" onClick={() => setPicker(true)}><FolderOpen className="size-3.5" /></button>''',
    '''<button className="btn btn-ghost btn-sm btn-icon" title="Open local folder" aria-label="Open local folder" onClick={() => setPicker(true)}><FolderOpen className="size-3.5" /></button>''')
rep('''{projectId && <a className="btn btn-ghost btn-sm btn-icon" title="Download project as zip" href={`/api/workspace/${projectId}/download`}><Download className="size-3.5" /></a>}''',
    '''{projectId && <a className="btn btn-ghost btn-sm btn-icon" title="Download project as zip" aria-label="Download project as zip" href={`/api/workspace/${projectId}/download`}><Download className="size-3.5" /></a>}''')
rep('''            title={stats?.project.kind === "local" ? "Unlink this local folder (your files are kept)" : "Delete this workspace and everything in it"}''',
    '''            title={stats?.project.kind === "local" ? "Unlink this local folder (your files are kept)" : "Delete this workspace and everything in it"}
            aria-label={stats?.project.kind === "local" ? "Unlink local folder" : "Delete workspace"}''')

# terminal: one toggle (the bar itself), no second floating pill
rep('''            <PanelToggle side="bottom" open={termOpen} onClick={() => setTermOpen(!termOpen)} label="terminal" className="absolute right-3 -top-3 z-30" />
            {termOpen ? (
              <TerminalPanel pid={projectId} running={running} />
            ) : (
              <button onClick={() => setTermOpen(true)} className="w-full h-full flex items-center gap-2 px-3 text-[11px] text-slate-400 bg-[var(--terminal-bg)] hover:text-[color:var(--text)]">
                <SquareTerminal className="size-3.5 text-emerald-300" /> Terminal {running && <Loader2 className="size-3 animate-spin text-emerald-300" />}
              </button>
            )}''',
    '''            {termOpen ? (
              <TerminalPanel pid={projectId} running={running} onCollapse={() => setTermOpen(false)} />
            ) : (
              <button type="button" onClick={() => setTermOpen(true)} aria-label="Expand terminal" title="Expand terminal" className="w-full h-full flex items-center gap-2 px-3 text-[11px] text-slate-400 bg-[var(--terminal-bg)] hover:text-[color:var(--text)]">
                <SquareTerminal className="size-3.5 text-emerald-300" /> Terminal
                {running && <Loader2 className="size-3 animate-spin text-emerald-300" />}
                <span className="ml-auto"><PanelBottomOpen className="size-3.5" strokeWidth={2.1} /></span>
              </button>
            )}''')
p.write_text(s, encoding="utf-8")
print("patched workspace")
