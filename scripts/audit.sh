#!/usr/bin/env bash
# Usage: audit.sh <theme: dark|light|system> <path> [<path>...]
# Loads each path with the given theme and writes the audit JSON to scripts/shots/audit-<theme>-<slug>.json
theme="$1"; shift
for p in "$@"; do
  slug=$(echo "$p" | tr '/' '_' | sed 's/^_//; s/[?&=]/-/g'); [ -z "$slug" ] && slug="root"
  agent-browser open "http://localhost:3000$p" >/dev/null 2>&1
  agent-browser eval "localStorage.setItem('lumivane-theme','$theme')" >/dev/null 2>&1
  agent-browser reload >/dev/null 2>&1
  agent-browser wait --load networkidle >/dev/null 2>&1 || true
  sleep 1.5
  agent-browser eval "$(cat /home/z/my-project/scripts/audit.js)" --json > "/home/z/my-project/scripts/shots/audit-$theme-$slug.json" 2>&1
  echo "saved audit-$theme-$slug.json"
done
