#!/usr/bin/env bash
# Builds a clean copy of this repository for public release: only the files
# listed below, a fresh git history, and a scan that fails on private data.
#
#   scripts/export-public.sh ../argali-public
#
# Extra private strings to scan for (host names, user names, e-mails) can be
# given in PRIVATE_PATTERNS, separated by "|":
#   PRIVATE_PATTERNS='my-gpu-box|myname' scripts/export-public.sh ../out
set -euo pipefail

target="${1:?usage: $0 TARGET_DIR}"
source_dir="$(cd "$(dirname "$0")/.." && pwd)"

if [ -e "$target" ] && [ -n "$(ls -A "$target" 2>/dev/null)" ]; then
  echo "error: $target exists and is not empty" >&2
  exit 1
fi

# Public allowlist. Internal notes (docs/internal), raw benchmark evidence
# (benchmark-results) and local tool config are deliberately left out.
include=(
  .github
  .gitignore
  bench
  bin
  docs/architecture.md
  docs/assets
  docs/configuration.md
  examples
  scripts/check-private.sh
  scripts/export-public.sh
  src
  templates
  test
  AGENTS.md
  CONTRIBUTING.md
  LICENSE
  README.md
  SECURITY.md
  package.json
  research
  sandbox-macos.sb
)

mkdir -p "$target"
cd "$source_dir"
for item in "${include[@]}"; do
  # Files git knows about or would add (respects .gitignore).
  git ls-files -z --cached --others --exclude-standard -- "$item" | while IFS= read -r -d '' file; do
    mkdir -p "$target/$(dirname "$file")"
    cp -p "$file" "$target/$file"
  done
done

# Generic patterns: private LAN addresses, home paths, secrets.
patterns='192\.168\.[0-9]+\.[0-9]+|10\.[0-9]+\.[0-9]+\.[0-9]+:11434|/Users/[A-Za-z0-9_-]+|sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|BEGIN [A-Z ]*PRIVATE KEY'
user_name="$(id -un)"
patterns="$patterns|$user_name"
if [ -n "${PRIVATE_PATTERNS:-}" ]; then patterns="$patterns|$PRIVATE_PATTERNS"; fi

if hits="$(grep -rInE "$patterns" "$target" --exclude-dir=.git | grep -v -e 'scripts/export-public.sh' -e 'scripts/check-private.sh')"; then
  echo "error: private data found in the export:" >&2
  echo "$hits" >&2
  exit 1
fi

cd "$target"
git init -q
git add -A
echo "Exported $(git ls-files | wc -l | tr -d ' ') files to $target (no commits made)."
echo "Review, then: git -C $target commit -m 'Initial public release'"
