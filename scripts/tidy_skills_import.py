#!/usr/bin/env python3
"""Tidy the nested ternary left in the skill-import listing into three named candidates."""
import pathlib

p = pathlib.Path("/home/z/my-project/src/lib/skills.ts")
lines = p.read_text(encoding="utf-8").split("\n")
i = next(k for k, l in enumerate(lines) if l.startswith("      skills.push(...(files.filter("))
lines[i:i + 1] = [
    "      const bySkill = files.filter((t) => /(^|\\/)SKILL\\.md$/i.test(t.path));",
    "      const byCommand = files.filter((t) => /(^|\\/)(\\.claude\\/)?commands\\/[^/]+\\.md$/i.test(t.path));",
    "      skills.push(...(bySkill.length ? bySkill : byCommand.length ? byCommand : files.filter((t) => /^README\\.md$/i.test(t.path))));",
]
p.write_text("\n".join(lines), encoding="utf-8")
print("ok")
