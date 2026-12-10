#!/usr/bin/env python3
"""Free the skill name "caveman": rename the built-in, migrate stored data, make skill names
unique at write time, make the sticky-style rule category based, polish the Skills page."""
import pathlib

ROOT = pathlib.Path("/home/z/my-project")


def patch(rel, pairs):
    p = ROOT / rel
    s = p.read_text(encoding="utf-8")
    for old, new in pairs:
        assert s.count(old) == 1, (rel, old[:80], s.count(old))
        s = s.replace(old, new)
    p.write_text(s, encoding="utf-8")


# ── catalog: the built-in is "blunt" now; "caveman" is left free for the community skill ──
p = ROOT / "src/lib/catalog.ts"
lines = p.read_text(encoding="utf-8").split("\n")
i = next(k for k, l in enumerate(lines) if l.startswith('  S("caveman", "Caveman (legacy terse alias)"'))
assert lines[i + 1].startswith("    `Reply in the original caveman mode:"), lines[i + 1][:60]
lines[i:i + 2] = [
    '  S("blunt", "Blunt (plain-spoken)", "Style", "Plain, direct answers: the point first, then the reason, no padding.",',
    '    `Reply blunt. Answer first, then the reason — [thing] [action] [reason]. No greeting, no filler, no recap, no chatter between tool calls. One idea per sentence, about 20 words max, active voice. Drop articles and filler but NEVER drop negations (not / never / no / only) and keep numbers, units, code, commands, paths and error messages exact. Use full sentences for security warnings and irreversible actions. User says "stop blunt" or "/blunt off" → return to normal style.`),',
]
s = "\n".join(lines)
old = 'Ultra-compressed replies: answer first, no filler, code stays exact. Renamed from the original Caveman skill.",'
assert s.count(old) == 1
s = s.replace(old, 'Ultra-compressed replies: answer first, no filler, code stays exact.",')
old = "export const BUILTIN_SKILLS: Skill[] = ["
assert s.count(old) == 1
s = s.replace(old, '''/* Names below belong to the built-ins. "caveman" is deliberately NOT one of them, so the original
   community Caveman skill can be imported or created as a normal skill and never clashes. */
export const BUILTIN_SKILLS: Skill[] = [''')
old = "  S(\"ultracave\", \"Ultracave (max terse)\""
assert s.count(old) == 1
k = s.index(old)
end = s.index("\n];", k)
s = s[:end + 1] + "];\n\n/** Built-ins whose name changed: old stored id → id they were renamed to. */\nexport const RENAMED_BUILTIN_SKILLS: Record<string, string> = { \"sk-caveman\": \"sk-blunt\" };" + s[end + 3:]
p.write_text(s, encoding="utf-8")
print("catalog ok")

# ── skills: unique names, user-added skills never hidden by a built-in ──
patch("src/lib/skills.ts", [
    ('''export async function listSkills(): Promise<Skill[]> {
  await seedAll();
  const all = await store.list<Skill>("skills");
  return all.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}
''',
     '''/** Safety net for data written before names were made unique: a skill you added yourself always wins over a built-in with the same name. */
function resolveNameClashes(all: Skill[]): Skill[] {
  const own = new Set(all.filter((s) => s.source !== "builtin").map((s) => s.name));
  return all.filter((s) => s.source !== "builtin" || !own.has(s.name));
}

export async function listSkills(): Promise<Skill[]> {
  await seedAll();
  const all = resolveNameClashes(await store.list<Skill>("skills"));
  return all.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}

/** True when a stored skill already uses this name (optionally ignoring one skill, e.g. the one being edited). */
export async function nameTaken(name: string, exceptId?: string): Promise<boolean> {
  return (await store.list<Skill>("skills")).some((s) => s.name === name && s.id !== exceptId);
}

/** The wanted name, or name-2, name-3 … when something already uses it. Nothing stored is ever replaced. */
export function unusedName(name: string, taken: Set<string>): string {
  if (!taken.has(name)) return name;
  for (let i = 2; ; i++) if (!taken.has(`${name}-${i}`)) return `${name}-${i}`;
}
'''),
    ('''  const out: Skill[] = [];
  for (const f of found) {''',
     '''  const out: Skill[] = [];
  const taken = new Set((await store.list<Skill>("skills")).map((s) => s.name));
  for (const f of found) {'''),
    ('''    const name = cleanName(meta.name || f.folder);
''', '''    const name = unusedName(cleanName(meta.name || f.folder), taken);
    taken.add(name);
'''),
])

# ── seeding: remove the retired built-in record, keep customised text, move chats to the new name ──
patch("src/lib/providers.ts", [
    ('import { PRESET_PROVIDERS, PRESET_MCP, BUILTIN_SKILLS, mkModel } from "./catalog";',
     'import { PRESET_PROVIDERS, PRESET_MCP, BUILTIN_SKILLS, RENAMED_BUILTIN_SKILLS, mkModel } from "./catalog";'),
    ('import type { Combo, McpServer, ModelInfo, Provider, Skill, Target } from "./types";',
     'import type { Chat, Combo, McpServer, ModelInfo, Provider, Skill, Target } from "./types";'),
    ('''          if (cur && !cur.edited && cur.instructions !== s.instructions)
            await store.put("skills", s.id, { ...cur, instructions: s.instructions, title: s.title, description: s.description, category: s.category });
        }
      }
    })().catch((e) => {''',
     '''          if (cur && !cur.edited && cur.instructions !== s.instructions)
            await store.put("skills", s.id, { ...cur, instructions: s.instructions, title: s.title, description: s.description, category: s.category });
        }
      }
      await migrateSkills();
    })().catch((e) => {'''),
    ('''export async function listProviders(): Promise<Provider[]> {''',
     '''/* Built-in records that no longer ship are removed. A renamed one takes a user's customised
   instructions with it, so nothing they wrote is lost. Runs on every start; it is idempotent. */
async function retireUnknownBuiltins(): Promise<void> {
  const ids = new Set(BUILTIN_SKILLS.map((s) => s.id));
  for (const old of await store.list<Skill>("skills")) {
    if (old.source !== "builtin" || ids.has(old.id)) continue;
    const to = RENAMED_BUILTIN_SKILLS[old.id];
    await store.del("skills", old.id);
    if (to && old.edited) await store.put("skills", to, { ...old, id: to, name: to.slice(3), edited: true });
  }
}

/* Data fixes that must run exactly once per data directory. */
async function migrateSkills(): Promise<void> {
  await retireUnknownBuiltins();
  const key = "skills-caveman-renamed";
  const done = await store.get<Record<string, boolean>>("settings", "migrations");
  if (done?.[key]) return;
  // Chats that still had the retired built-in active follow the rename — unless the user has
  // already added a skill with the old name, which is theirs and stays active as it is.
  if (!(await store.list<Skill>("skills")).some((s) => s.name === "caveman")) {
    for (const ch of await store.list<Chat>("chats")) {
      if (!ch.activeSkills?.includes("caveman")) continue;
      await store.put("chats", ch.id, { ...ch, activeSkills: ch.activeSkills.map((n) => (n === "caveman" ? "blunt" : n)) });
    }
  }
  await store.put("settings", "migrations", { ...done, [key]: true });
}

export async function listProviders(): Promise<Provider[]> {'''),
])

# ── API: reject a duplicate name instead of creating a second skill with it ──
patch("src/lib/api.ts", [
    ('import { importSkillsFromUrl, listSkills } from "./skills";', 'import { cleanName, importSkillsFromUrl, listSkills, nameTaken } from "./skills";'),
    ('''  const name = (b.name || "").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "");
  if (!name || !b.instructions) throw bad("name and instructions required");
''', '''  const name = cleanName(b.name || "");
  if (!name || !b.instructions) throw bad("name and instructions required");
  if (await nameTaken(name)) throw bad(`A skill named "${name}" already exists. Choose another name or delete the existing skill first.`, 409);
'''),
    ('''  const b = (await c.body()) as Partial<Skill>;
  const edited = b.instructions != null && b.instructions !== cur.instructions ? true : cur.edited;
  return store.put("skills", cur.id, { ...cur, ...b, id: cur.id, source: cur.source, edited });''',
     '''  const b = (await c.body()) as Partial<Skill>;
  const name = b.name != null ? cleanName(b.name) : cur.name;
  if (await nameTaken(name, cur.id)) throw bad(`A skill named "${name}" already exists. Choose another name.`, 409);
  const edited = b.instructions != null && b.instructions !== cur.instructions ? true : cur.edited;
  return store.put("skills", cur.id, { ...cur, ...b, name, id: cur.id, source: cur.source, edited });'''),
])

# ── runner: any Style skill is sticky, decided by category rather than hard-coded names ──
patch("src/lib/runner.ts", [
    ('''      else if (["caveman", "ultracave"].includes(skillName)) activeNames.add(skillName);''',
     '''      else if (skills.find((s) => s.name === skillName)?.category === "Style") activeNames.add(skillName);'''),
])

# ── composer hand-off: the Skills page navigates with a full page load, so the bus event was lost ──
patch("src/lib/client.ts", [
    ('''export function useLocal<T>(key: string, init: T): [T, (v: T | ((p: T) => T)) => void] {''',
     '''/** Hand a composer draft to the Playground across a full page navigation (read it with `takePrefill`). */
export function stashPrefill(text: string) {
  try {
    localStorage.setItem("lmv:prefill", text);
  } catch { /* ignore */ }
}
export function takePrefill(): string | null {
  try {
    const t = localStorage.getItem("lmv:prefill");
    localStorage.removeItem("lmv:prefill");
    return t;
  } catch {
    return null;
  }
}

export function useLocal<T>(key: string, init: T): [T, (v: T | ((p: T) => T)) => void] {'''),
])
patch("src/components/pages/Playground.tsx", [
    ('''import { api, bus, cx, timeAgo, toast, useApi, useIsMobile, useLocal, useResize, downloadBlob, copyText } from "@/lib/client";''',
     '''import { api, bus, cx, timeAgo, toast, useApi, useIsMobile, useLocal, useResize, downloadBlob, copyText, takePrefill } from "@/lib/client";'''),
    ('''  // when starting a chat, the first user message with /caveman etc handles sticky skills server side; sync after load
  useEffect(() => {
    const f = (e: Event) => setValue((e as CustomEvent<string>).detail);
    bus.addEventListener("prefill", f);
    return () => bus.removeEventListener("prefill", f);
  }, []);''',
     '''  // when starting a chat, the first user message with /terse, /blunt … makes that style sticky server side; sync after load.
  // The Skills page hands over a draft through storage because it navigates with a full page load.
  useEffect(() => {
    const f = (e: Event) => setValue((e as CustomEvent<string>).detail);
    bus.addEventListener("prefill", f);
    const stashed = takePrefill();
    if (stashed) setValue((v) => v || stashed);
    return () => bus.removeEventListener("prefill", f);
  }, []);'''),
])
patch("src/lib/version.ts", [
    ('''custom skills, GitHub import (e.g. /caveman).''', '''custom skills, GitHub import (for example the community Caveman skill).'''),
])

# ── Skills page ──
patch("src/components/pages/Skills.tsx", [
    ('''import { api, bus, cx, toast, useApi } from "@/lib/client";''', '''import { api, cx, stashPrefill, toast, useApi } from "@/lib/client";'''),
    ('''import { Field, Modal, PageHeader, Spinner, Switch } from "../ui";''', '''import { Field, Modal, PageHeader, Spinner, Switch, Tabs } from "../ui";'''),
    ('''  const list = (data || []).filter(''', '''  const count = (c: string) => (data || []).filter((s) => s.category === c).length;
  const list = (data || []).filter('''),
    ('''        <div className="text-[11px] text-slate-500 mt-1.5">Finds every <code>SKILL.md</code> (or <code>commands/*.md</code>) in the repository and registers each as a slash command.</div>''',
     '''        <div className="text-[11px] text-slate-500 mt-1.5">Finds every <code>SKILL.md</code> (or <code>commands/*.md</code>) in the repository and registers each as a slash command. Imported skills are yours: a name that is already taken gets a numeric suffix, so nothing you added is ever replaced.</div>'''),
    ('''        <div className="flex gap-1 flex-wrap">{cats.map((c) => <button key={c} onClick={() => setCat(c)} className={cx("px-3 h-9 rounded-xl text-xs font-medium", cat === c ? "bg-violet-500/25 text-[color:var(--on-tint)]" : "bg-white/[.05] text-slate-400 hover:text-[color:var(--text)]")}>{c}</button>)}</div>''',
     '''        <div className="max-w-full overflow-x-auto">
          <Tabs className="[&>button]:px-3" tabs={cats.map((c) => ({ id: c, label: <>{c}<span className="ml-1.5 text-[11px] font-normal opacity-60">{c === "All" ? (data || []).length : count(c)}</span></> }))} value={cat} onChange={setCat} />
        </div>'''),
    ('''              <Switch on={s.enabled} onChange={async (v) => { await api(`/skills/${s.id}`, { method: "PUT", body: { enabled: v } }); reload(true); }} />''',
     '''              <Switch on={s.enabled} title={`${s.enabled ? "Disable" : "Enable"} /${s.name}`} onChange={async (v) => { await api(`/skills/${s.id}`, { method: "PUT", body: { enabled: v } }); reload(true); }} />'''),
    ('''              <button className="btn btn-sm" onClick={() => { bus.dispatchEvent(new CustomEvent("prefill", { detail: `/${s.name} ` })); location.href = "/playground"; }}>Use</button>''',
     '''              <button className="btn btn-sm" onClick={() => { stashPrefill(`/${s.name} `); location.href = "/playground"; }}>Use in Playground</button>'''),
    ('''<button className="btn btn-sm btn-danger btn-icon" onClick={async () => { await api(`/skills/${s.id}`, { method: "DELETE" }); reload(true); }}><Trash2 className="size-3.5" /></button>''',
     '''<button className="btn btn-sm btn-danger btn-icon" title="Delete skill" aria-label={`Delete /${s.name}`} onClick={async () => { await api(`/skills/${s.id}`, { method: "DELETE" }); toast(`Deleted /${s.name}`); reload(true); }}><Trash2 className="size-3.5" /></button>'''),
])
print("ok")
