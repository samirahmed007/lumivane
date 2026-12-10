import * as store from "./store";
import { seedAll } from "./providers";
import type { Skill } from "./types";

/** Safety net for data written before names were made unique: a skill you added yourself always wins over a built-in with the same name. */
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

export function parseFrontmatter(md: string): { meta: Record<string, string>; body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(md.trim());
  if (!m) return { meta: {}, body: md.trim() };
  const meta: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_-]+):\s*(.*)$/.exec(line);
    if (kv) meta[kv[1].toLowerCase()] = kv[2].replace(/^["']|["']$/g, "").trim();
  }
  return { meta, body: m[2].trim() };
}

export const cleanName = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "skill";

export async function importSkillsFromUrl(input: string): Promise<Skill[]> {
  const url = input.trim().replace(/\.git$/, "");
  const found: { path: string; raw: string; folder: string }[] = [];
  const rawMd = /^https?:\/\/(raw\.githubusercontent\.com|gist\.githubusercontent\.com)\/.+\.md$/i.test(url) ? url : null;
  const blob = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+\.md)$/i.exec(url);
  if (rawMd) found.push({ path: rawMd, raw: rawMd, folder: rawMd.split("/").slice(-2, -1)[0] });
  else if (blob) found.push({ path: blob[4], raw: `https://raw.githubusercontent.com/${blob[1]}/${blob[2]}/${blob[3]}/${blob[4]}`, folder: blob[4].split("/").slice(-2, -1)[0] || blob[2] });
  else {
    const m = /^https?:\/\/github\.com\/([^/]+)\/([^/#?]+)(?:\/tree\/([^/]+)(?:\/(.+))?)?/i.exec(url);
    if (!m) throw new Error("Provide a GitHub repository URL or a raw .md URL");
    const [, owner, repo, branch, sub] = m;
    const ref = branch || "HEAD";
    const headers = { "user-agent": "lumivane" };
    const rawUrl = (p: string) => `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${p}`;
    const skills: { path: string }[] = [];
    let listed = true;
    try {
      const r = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/trees/${ref}?recursive=1`, { headers: { ...headers, accept: "application/vnd.github+json" } });
      if (!r.ok) throw new Error(`GitHub API ${r.status}: ${(await r.text()).slice(0, 200)}`);
      const tree = ((await r.json()) as { tree: { path: string; type: string }[] }).tree;
      const files = tree.filter((t) => t.type === "blob" && (!sub || t.path.startsWith(sub)));
      const bySkill = files.filter((t) => /(^|\/)SKILL\.md$/i.test(t.path));
      const byCommand = files.filter((t) => /(^|\/)(\.claude\/)?commands\/[^/]+\.md$/i.test(t.path));
      skills.push(...(bySkill.length ? bySkill : byCommand.length ? byCommand : files.filter((t) => /^README\.md$/i.test(t.path))));
    } catch (e) {
      // The tree API allows 60 anonymous requests per hour. Without it, try the places skills
      // usually live — plain files that need no API — before giving up.
      listed = false;
      const base = (sub || "").replace(/^\/+|\/+$/g, "");
      const candidates = base ? [`${base}/SKILL.md`] : ["SKILL.md", `skills/${repo}/SKILL.md`, `${repo}/SKILL.md`, `.claude/skills/${repo}/SKILL.md`, `.agents/skills/${repo}/SKILL.md`, `.codex/skills/${repo}/SKILL.md`, `.claude/commands/${repo}.md`, `commands/${repo}.md`, "README.md"];
      const probes = await Promise.all(candidates.map(async (path) => ((await fetch(rawUrl(path), { headers })).ok ? { path } : null)));
      skills.push(...probes.filter((x): x is { path: string } => x !== null).slice(0, 1));
      if (!skills.length) throw e instanceof Error ? new Error(`${e.message} — GitHub's rate limit was reached and no skill file was found in the common locations. Retry in a few minutes or paste a raw SKILL.md URL.`) : e;
    }
    for (const s of skills.slice(0, 40)) {
      const parts = s.path.split("/");
      const folder = /SKILL\.md$/i.test(s.path) ? parts[parts.length - 2] || repo : parts[parts.length - 1].replace(/\.md$/i, "");
      found.push({ path: s.path, raw: rawUrl(s.path), folder: /^README/i.test(s.path) ? repo : folder });
    }
    if (!found.length) throw new Error(listed ? "No SKILL.md / commands/*.md / README.md found in that repository" : "No SKILL.md found in the common locations of that repository");
  }
  const out: Skill[] = [];
  const taken = new Set((await store.list<Skill>("skills")).map((s) => s.name));
  for (const f of found) {
    const r = await fetch(f.raw, { headers: { "user-agent": "lumivane" } });
    if (!r.ok) continue;
    const md = await r.text();
    const { meta, body } = parseFrontmatter(md);
    const name = unusedName(cleanName(meta.name || f.folder), taken);
    taken.add(name);
    const sk: Skill = {
      id: "sk-gh-" + name,
      name,
      title: meta.name ? meta.name.replace(/-/g, " ") : f.folder,
      description: (meta.description || body.split("\n").find((l) => l.trim() && !l.startsWith("#")) || "Imported skill").slice(0, 300),
      instructions: body.slice(0, 30000),
      category: "Imported",
      source: "github",
      sourceUrl: url,
      enabled: true,
      createdAt: Date.now(),
    };
    await store.put("skills", sk.id, sk);
    out.push(sk);
  }
  if (!out.length) throw new Error("Could not download any skill files");
  return out;
}
