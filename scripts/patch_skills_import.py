#!/usr/bin/env python3
"""Skill import: when GitHub's tree API is unavailable (anonymous rate limit), read the skill
from its usual location in the repository instead of failing."""
import pathlib

p = pathlib.Path("/home/z/my-project/src/lib/skills.ts")
s = p.read_text(encoding="utf-8")


def rep(old, new):
    global s
    assert s.count(old) == 1, (old[:80], s.count(old))
    s = s.replace(old, new)


rep('''    const [, owner, repo, branch, sub] = m;
    const r = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/trees/${branch || "HEAD"}?recursive=1`, { headers: { accept: "application/vnd.github+json", "user-agent": "lumivane" } });
    if (!r.ok) throw new Error(`GitHub API ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const tree = ((await r.json()) as { tree: { path: string; type: string }[] }).tree;
    const files = tree.filter((t) => t.type === "blob" && (!sub || t.path.startsWith(sub)));
    let skills = files.filter((t) => /(^|\\/)SKILL\\.md$/i.test(t.path));
    if (!skills.length) skills = files.filter((t) => /(^|\\/)(\\.claude\\/)?commands\\/[^/]+\\.md$/i.test(t.path));
    if (!skills.length) skills = files.filter((t) => /^README\\.md$/i.test(t.path));
    for (const s of skills.slice(0, 40)) {''',
    '''    const [, owner, repo, branch, sub] = m;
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
      skills.push(...(files.filter((t) => /(^|\\/)SKILL\\.md$/i.test(t.path)).length ? files.filter((t) => /(^|\\/)SKILL\\.md$/i.test(t.path)) : files.filter((t) => /(^|\\/)(\\.claude\\/)?commands\\/[^/]+\\.md$/i.test(t.path)).length ? files.filter((t) => /(^|\\/)(\\.claude\\/)?commands\\/[^/]+\\.md$/i.test(t.path)) : files.filter((t) => /^README\\.md$/i.test(t.path))));
    } catch (e) {
      // The tree API allows 60 anonymous requests per hour. Without it, try the places skills
      // usually live — plain files that need no API — before giving up.
      listed = false;
      const base = (sub || "").replace(/^\\/+|\\/+$/g, "");
      const candidates = base ? [`${base}/SKILL.md`] : ["SKILL.md", `skills/${repo}/SKILL.md`, `${repo}/SKILL.md`, `.claude/skills/${repo}/SKILL.md`, `.agents/skills/${repo}/SKILL.md`, `.codex/skills/${repo}/SKILL.md`, `.claude/commands/${repo}.md`, `commands/${repo}.md`, "README.md"];
      const probes = await Promise.all(candidates.map(async (path) => ((await fetch(rawUrl(path), { headers })).ok ? { path } : null)));
      skills.push(...probes.filter((x): x is { path: string } => x !== null).slice(0, 1));
      if (!skills.length) throw e instanceof Error ? new Error(`${e.message} — GitHub's rate limit was reached and no skill file was found in the common locations. Retry in a few minutes or paste a raw SKILL.md URL.`) : e;
    }
    for (const s of skills.slice(0, 40)) {''')
rep('''      found.push({ path: s.path, raw: `https://raw.githubusercontent.com/${owner}/${repo}/${branch || "HEAD"}/${s.path}`, folder:''',
    '''      found.push({ path: s.path, raw: rawUrl(s.path), folder:''')
rep('''    if (!found.length) throw new Error("No SKILL.md / commands/*.md / README.md found in that repository");''',
    '''    if (!found.length) throw new Error(listed ? "No SKILL.md / commands/*.md / README.md found in that repository" : "No SKILL.md found in the common locations of that repository");''')
p.write_text(s, encoding="utf-8")
print("ok")
