#!/usr/bin/env bash
# Secret scan for the CoinGecko API key.
#
#   scripts/check-secrets.sh --staged   staged changes only (used by .githooks/pre-commit)
#   scripts/check-secrets.sh --all      working tree (tracked + untracked, not ignored) and full git history
#
# Matches: the literal key from $CG_KEY_FILE (default ~/.cg_key, if present), anything shaped like a
# CoinGecko key ("CG-" + 20 or more key characters), a key-like literal assigned to x-cg-pro-api-key /
# x_cg_pro_api_key, and any committed .env file. Never prints the key itself.
set -euo pipefail

mode="${1:---staged}"
key_file="${CG_KEY_FILE:-$HOME/.cg_key}"
key_shape='CG-[A-Za-z0-9_-]{20,}'
header_literal='x[-_]cg[-_]pro[-_]api[-_]key["'"'"']?[[:space:]]*[:=][[:space:]]*["'"'"']?[A-Za-z0-9_-]{20,}'
found=0

fail() { echo "check-secrets: $1" >&2; found=1; }

# $1 = description, then reads text on stdin
scan_text() {
  local what="$1" text
  text="$(cat)"
  [ -z "$text" ] && return 0
  if [ -s "$key_file" ] && printf '%s' "$text" | grep -qF -f <(tr -d '\r\n' < "$key_file"; echo); then
    fail "the literal CoinGecko key appears in $what"
  fi
  if printf '%s' "$text" | grep -qE "$key_shape"; then
    fail "a CoinGecko-key-shaped string (CG-...) appears in $what"
  fi
  if printf '%s' "$text" | grep -qiE "$header_literal"; then
    fail "a literal value is assigned to x-cg-pro-api-key in $what"
  fi
}

env_files() { grep -E '(^|/)\.env($|\.)' | grep -vE '(^|/)\.env\.example$' || true; }

case "$mode" in
  --staged)
    bad="$(git diff --cached --name-only --diff-filter=ACMR | env_files)"
    [ -n "$bad" ] && fail "refusing to commit env file(s): $bad"
    # Process substitution, not a pipe: scan_text must run in this shell so `found` survives.
    scan_text "staged changes" < <(git diff --cached -U0 --diff-filter=ACMR | grep -E '^\+' || true)
    ;;
  --all)
    bad="$(git ls-files --cached --others --exclude-standard | env_files)"
    [ -n "$bad" ] && fail "env file(s) are tracked or not ignored: $bad"
    while IFS= read -r f; do
      [ -f "$f" ] && scan_text "$f" < "$f"
    done < <(git ls-files --cached --others --exclude-standard)
    if git rev-parse --verify -q HEAD >/dev/null; then
      bad="$(git log --all --name-only --pretty=format: | sort -u | env_files)"
      [ -n "$bad" ] && fail "env file(s) exist in git history: $bad"
      scan_text "git history" < <(git log --all -p --no-color)
    fi
    ;;
  *)
    echo "usage: $0 --staged | --all" >&2
    exit 2
    ;;
esac

if [ "$found" -ne 0 ]; then
  echo "check-secrets: FAILED. Remove the secret before committing or pushing." >&2
  exit 1
fi
echo "check-secrets: OK ($mode)"
