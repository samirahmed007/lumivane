#!/usr/bin/env python3
"""Markdown/ModelPicker/Messages: lint-safe state derivation (previous-value state instead of refs read in render)."""
import pathlib

def patch(path, pairs):
    p = pathlib.Path(path)
    s = p.read_text(encoding="utf-8")
    for old, new in pairs:
        assert s.count(old) == 1, (path, old[:70], s.count(old))
        s = s.replace(old, new)
    p.write_text(s, encoding="utf-8")

patch("/home/z/my-project/src/components/Markdown.tsx", [(
'''  const lastStream = useRef(streaming);
  const lastPulse = useRef(pulse);
  if (pulse !== lastPulse.current) {
    lastPulse.current = pulse;
    if (!touched) setOpen(true);
  } else if (streaming !== lastStream.current) {
    lastStream.current = streaming;
    if (!touched) setOpen(streaming ? false : !long);
  }''',
'''  const [prevStream, setPrevStream] = useState(streaming);
  const [prevPulse, setPrevPulse] = useState(pulse);
  if (pulse !== prevPulse) {
    setPrevPulse(pulse);
    if (!touched) setOpen(true);
  } else if (streaming !== prevStream) {
    setPrevStream(streaming);
    if (!touched) setOpen(streaming ? false : !long);
  }''')])

patch("/home/z/my-project/src/components/playground/Messages.tsx", [(
'''  const elapsed = useElapsed(m.createdAt || Date.now(), streaming);''',
'''  const elapsed = useElapsed(m.createdAt || 0, streaming);''')])
print("ok")
