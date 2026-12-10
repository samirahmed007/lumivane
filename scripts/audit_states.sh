#!/usr/bin/env bash
# Audit interactive states (open menus, dialogs, an open chat, a selected provider) in one theme.
# Usage: audit_states.sh <theme: dark|light> [<state>...]
# Results: scripts/shots/audit-<theme>-state-<name>.json
theme="$1"; shift
cd "$(dirname "${BASH_SOURCE[0]}")/.."
SHOTS="$PWD/scripts/shots"
AUDIT="$(cat scripts/audit.js)"

HELPERS='
const name = (b) => (b.getAttribute("aria-label") || b.textContent || "").trim();
const vis = (b) => b.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
const byName = (re) => [...document.querySelectorAll("button, a[role=\"button\"], [role=\"tab\"], [role=\"menuitem\"]")].filter((b) => vis(b) && re.test(name(b)));
const click = (el) => { if (!el) return "NOT FOUND"; el.click(); return name(el).slice(0, 40); };
const byExactText = (text) => [...document.querySelectorAll("div, span, li, button, a")].filter((b) => vis(b) && b.children.length <= 3 && b.textContent.trim() === text).pop();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (find, ms = 15000) => { for (const end = Date.now() + ms; ; ) { const el = find(); if (el) return el; if (Date.now() > end) return null; await sleep(200); } };
const openChat = async () => { const item = await waitFor(() => [...document.querySelectorAll(".cursor-pointer.group")].find((e) => /todo|Python/i.test(e.textContent))); const r = click(item); await waitFor(() => document.querySelector(".codeblock")); return r; };
'

run() { agent-browser eval "(async function(){ $HELPERS return ($1); })()" 2>&1 | tail -1 | cut -c1-90; }

state() { # state <name> <path> <setup js> [<second js>]
  local name="$1" path="$2" setup="$3" second="${4:-}"
  agent-browser open "http://localhost:3000$path" >/dev/null 2>&1
  agent-browser eval "localStorage.setItem('lumivane-theme','$theme')" >/dev/null 2>&1
  agent-browser reload >/dev/null 2>&1
  agent-browser wait --load networkidle >/dev/null 2>&1 || true
  sleep 1.5
  echo "  [$name] $(run "$setup")"
  if [ -n "$second" ]; then echo "      $(run "$second")"; fi
  sleep 0.8
  agent-browser eval "$AUDIT" --json > "$SHOTS/audit-$theme-state-$name.json" 2>&1
}

STATE_ARGS=("$@")
wanted() { [ ${#STATE_ARGS[@]} -eq 0 ] && return 0; local n; for n in "${STATE_ARGS[@]}"; do [ "$n" = "$1" ] && return 0; done; return 1; }

state() { # state <name> <path> <setup js> [<second js>]
  local name="$1" path="$2" setup="$3" second="${4:-}"
  wanted "$name" || return 0
  agent-browser open "http://localhost:3000$path" >/dev/null 2>&1
  agent-browser eval "localStorage.setItem('lumivane-theme','$theme')" >/dev/null 2>&1
  agent-browser reload >/dev/null 2>&1
  agent-browser wait --load networkidle >/dev/null 2>&1 || true
  sleep 1.5
  echo "  [$name] $(run "$setup")"
  if [ -n "$second" ]; then echo "      $(run "$second")"; fi
  sleep 0.8
  agent-browser eval "$AUDIT" --json > "$SHOTS/audit-$theme-state-$name.json" 2>&1
}

state chat /playground 'await openChat()'
state chat-menu /playground 'await openChat()' 'click(byName(/^More actions$/).pop())'
state model-menu /playground 'click(byName(/fallback chain/)[0])'
state workspace /playground 'click(byName(/^Expand workspace$/)[0])'
state providers-config /providers 'click(byExactText("Pollinations"))'
state routing-add /routing 'click(byName(/^Add model$/)[0])'
state mcp-add /mcp 'click(byName(/^Add server$/)[0])'
state skills-new /skills 'click(byName(/^New skill$/)[0])'
