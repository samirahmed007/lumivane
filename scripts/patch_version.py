#!/usr/bin/env python3
"""Version 2.4.0: bump the app, package and desktop versions and add an accurate changelog entry."""
import json
import pathlib

ROOT = pathlib.Path("/home/z/my-project")

p = ROOT / "src/lib/version.ts"
s = p.read_text(encoding="utf-8")
assert s.count('export const APP_VERSION = "2.3.0";') == 1
s = s.replace('export const APP_VERSION = "2.3.0";', 'export const APP_VERSION = "2.4.0";')
old = '''export const CHANGELOG: ChangelogEntry[] = [
  {
    version: "2.3.0",'''
assert s.count(old) == 1
new = '''export const CHANGELOG: ChangelogEntry[] = [
  {
    version: "2.4.0",
    date: "2026-12-09",
    title: "Free skill names · Media Studio rebuild · cleaner panels and theme loading",
    items: [
      "Skill names are now unique. The built-in that was called Caveman is named Blunt, so “caveman” is free: import or create the original community Caveman skill and it stays a skill of its own — it never replaces a built-in and is never replaced by one. Creating or renaming a skill to a name already in use is rejected with a clear message, an import that clashes gets a numeric suffix, and stored data migrates by itself (the old built-in record is removed, customised instructions are kept, chats follow the rename).",
      "Skill import no longer depends on GitHub's API alone: when its anonymous request limit is reached, the importer reads the skill file from its usual location in the repository.",
      "Skills page: category tabs with counts, named switches and delete buttons, and “Use in Playground” now carries the command into the composer (it used to be lost on navigation).",
      "Media Studio rebuilt: it always opens on a blank creation with a live preview of the output frame, starter ideas and quick actions; the controls and history are inline, resizable panels with one collapse button each; clips can be extended from their last frame and a whole extend chain plays back as one sequence; A/B compare lets you pick the second image; deleting asks for a second click.",
      "Playground: the chat history is an inline, resizable panel between the navigation and the conversation — one button collapses it completely instead of letting it cover the navigation.",
      "Providers page: the provider list is an inline sidebar with search, selection bar on top and collapsible category groups; selecting a provider opens its full configuration and model management.",
      "Code blocks can be shown again with “Show” while a task is still running; collapsing and expanding during streaming follows your choice instead of waiting for the run to finish.",
      "Themes: loading the app with Light or System selected no longer reports a hydration mismatch, and more surfaces that stayed dark or white in the wrong theme follow the theme.",
    ],
  },
  {
    version: "2.3.0",'''
s = s.replace(old, new)
old_item = '"The Caveman skill is renamed Terse; the original stays available as its own skill, and user-edited built-in skills are never overwritten by app updates.",'
assert s.count(old_item) == 1
s = s.replace(old_item, '"Built-in style skills: Terse (concise replies) and Ultracave; user-edited built-in skills are never overwritten by app updates. The former Caveman built-in was renamed in 2.4.0.",')
p.write_text(s, encoding="utf-8")

for rel in ("package.json", "desktop/package.json"):
    f = ROOT / rel
    t = f.read_text(encoding="utf-8")
    assert t.count('"version": "2.3.0"') == 1, rel
    f.write_text(t.replace('"version": "2.3.0"', '"version": "2.4.0"'), encoding="utf-8")
    json.loads(f.read_text(encoding="utf-8"))
print("ok")
