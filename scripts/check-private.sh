#!/usr/bin/env bash
# Fails if any file git tracks (or would add) contains private data: LAN
# addresses, home paths, secrets, your user name, or the extra patterns in
# PRIVATE_PATTERNS ("|"-separated, e.g. 'my-gpu-box|myname'). Run it before
# every push:
#
#   PRIVATE_PATTERNS='my-gpu-box' scripts/check-private.sh
set -euo pipefail
cd "$(dirname "$0")/.."

patterns='192\.168\.[0-9]+\.[0-9]+|10\.[0-9]+\.[0-9]+\.[0-9]+:11434|/Users/[A-Za-z0-9_-]+|sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|BEGIN [A-Z ]*PRIVATE KEY'
patterns="$patterns|$(id -un)"
if [ -n "${PRIVATE_PATTERNS:-}" ]; then patterns="$patterns|$PRIVATE_PATTERNS"; fi

files="$(git ls-files -z --cached --others --exclude-standard | tr '\0' '\n' | grep -v '^scripts/check-private.sh$' | grep -v '^scripts/export-public.sh$' || true)"
if [ -z "$files" ]; then echo "no files"; exit 0; fi
if hits="$(printf '%s\n' "$files" | tr '\n' '\0' | xargs -0 grep -InE "$patterns" 2>/dev/null)"; then
  echo "error: private data found:" >&2
  echo "$hits" >&2
  exit 1
fi
echo "No private data found in $(printf '%s\n' "$files" | wc -l | tr -d ' ') files."
