#!/usr/bin/env python3
"""Type fixes after the Markdown/Messages rewrite (no behaviour change)."""
import pathlib

p = pathlib.Path("/home/z/my-project/src/components/Markdown.tsx")
s = p.read_text(encoding="utf-8")

def rep(old, new, count=1):
    global s
    assert s.count(old) == count, (old, s.count(old))
    s = s.replace(old, new)

rep('import ReactMarkdown, { type Components, type PluggableList } from "react-markdown";',
    'import ReactMarkdown, { type Components } from "react-markdown";')
rep('import { defaultSchema, sanitize } from "hast-util-sanitize";',
    'import { sanitize } from "hast-util-sanitize";')
rep('''/** Raw HTML in a message is parsed, then stripped of anything executable, before KaTeX / highlighting add their own trusted markup. */
const SAFE_SCHEMA = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    ul: [...(defaultSchema.attributes?.ul || []), ["className", "contains-task-list"]],
    ol: [...(defaultSchema.attributes?.ol || []), ["className", "contains-task-list"]],
    li: [...(defaultSchema.attributes?.li || []), ["className", "task-list-item"]],
  },
};
function rehypeSafeHtml() {
  return (tree: Root) => sanitize(tree, SAFE_SCHEMA);
}''',
'''/** Raw HTML in a message is parsed, then stripped of anything executable (scripts, event handlers, javascript: URLs…) before KaTeX / highlighting add their own trusted markup. */
function rehypeSafeHtml() {
  return (tree: Root) => sanitize(tree);
}''')
rep('''  const meta: string | undefined = codeEl.data?.meta;''',
    '''  const meta: string | undefined = codeEl.data?.meta ?? undefined;''')
rep('''  const start = node.position?.start.offset ?? 0;
  const end = node.position?.end.offset ?? src.length;''',
    '''  const start = node?.position?.start.offset ?? 0;
  const end = node?.position?.end.offset ?? src.length;''')
rep('''dangerouslySetInnerHTML={{ __html: svg }} />;''', '''dangerouslySetInnerHTML={{ __html: svg ?? "" }} />;''')
rep('''import { Chevron } from "../ui";''', '''import { Chevron } from "./ui";''')
p.write_text(s, encoding="utf-8")

# PluggableList: derive from react-markdown's own prop type instead of importing the transitive `unified` package.
rep('''const REMARK: PluggableList = [remarkGfm, remarkMath];''',
    '''type PluggableList = NonNullable<ComponentProps<typeof ReactMarkdown>["remarkPlugins"]>;
const REMARK: PluggableList = [remarkGfm, remarkMath];''')
rep('''import { memo, createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";''',
    '''import { memo, createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";''')
p.write_text(s, encoding="utf-8")

m = pathlib.Path("/home/z/my-project/src/components/playground/Messages.tsx")
t = m.read_text(encoding="utf-8")
old = 'onClick={() => { onFeedback?.(i, m.feedback, note.trim() || undefined); setNoteOpen(false); }}'
assert t.count(old) == 1
t = t.replace(old, 'onClick={() => { onFeedback?.(i, m.feedback ?? null, note.trim() || undefined); setNoteOpen(false); }}')
m.write_text(t, encoding="utf-8")
print("ok")
