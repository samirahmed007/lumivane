#!/usr/bin/env python3
"""Remove specific unused named imports."""
import pathlib, re

def drop(path, module, names):
    p = pathlib.Path(path)
    s = p.read_text(encoding="utf-8")
    out = []
    for line in s.splitlines():
        m = re.match(r'import \{([^}]+)\} from "([^"]+)";$', line)
        if m and m.group(2) == module:
            parts = [x.strip() for x in m.group(1).split(",") if x.strip()]
            keep = [x for x in parts if re.sub(r"^type ", "", x).split(" as ")[-1].strip() not in names]
            assert len(keep) < len(parts), (path, module, names)
            line = f'import {{ {", ".join(keep)} }} from "{module}";' if keep else ""
        out.append(line)
    p.write_text("\n".join(out) + "\n", encoding="utf-8")
    print("cleaned", path)

drop("src/components/pages/Playground.tsx", "lucide-react", {"Check", "GitBranch", "PanelRightOpen", "Sparkles", "FolderTree"})
drop("src/components/pages/Playground.tsx", "../playground/Messages", {"PlanCard"})
drop("src/components/Markdown.tsx", "react", {"useRef"})
drop("src/components/playground/Messages.tsx", "lucide-react", {"ChevronDown", "ChevronRight"})
