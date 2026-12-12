#!/usr/bin/env bash
# Smoke tests for worktree-guard.sh
#
# Builds a throwaway git repo (optionally with a worktree under .worktrees/),
# runs the hook against simulated Edit/Write/NotebookEdit tool input, and asserts
# the expected pass (0) / block (2) behavior.
# Run: bash .claude/hooks/worktree-guard.test.sh

set -euo pipefail

HOOK="$(cd "$(dirname "$0")" && pwd)/worktree-guard.sh"
PASS=0
FAIL=0

# make_repo <with_worktree:0|1> -> echoes the repo root path
make_repo() {
  local with_wt="$1" tmp
  tmp=$(mktemp -d)
  git -C "$tmp" init -q -b main
  git -C "$tmp" config user.email t@t
  git -C "$tmp" config user.name t
  mkdir -p "$tmp/src" "$tmp/tests" "$tmp/docs"
  : > "$tmp/src/seed.ts"
  : > "$tmp/seed"
  git -C "$tmp" add -A
  git -C "$tmp" commit -q -m init
  if [ "$with_wt" = "1" ]; then
    git -C "$tmp" worktree add -q "$tmp/.worktrees/wt" -b wt main
  fi
  printf '%s' "$tmp"
}

# run <name> <repo_root> <field> <path> <expect_exit>
#   field = file_path | notebook_path
run() {
  local name="$1" root="$2" field="$3" path="$4" expect="$5"
  local payload code
  payload="{\"tool_input\":{\"${field}\":$(printf '%s' "$path" | jq -Rs .)},\"cwd\":\"$root\"}"
  set +e
  printf '%s' "$payload" | bash "$HOOK" >/dev/null 2>&1
  code=$?
  set -e
  if [ "$code" -eq "$expect" ]; then
    PASS=$((PASS + 1)); echo "ok   - $name (exit $code)"
  else
    FAIL=$((FAIL + 1)); echo "FAIL - $name (got $code, expected $expect)"
  fi
}

# --- no worktree: editing main src/tests is allowed (solo / integration) ---
R0=$(make_repo 0)
run "no worktree: edit main src passes"        "$R0" file_path "$R0/src/foo.ts"          0
run "no worktree: edit main tests passes"      "$R0" file_path "$R0/tests/foo.test.ts"   0

# --- worktree present: editing the MAIN checkout's src/tests is BLOCKED ---
R1=$(make_repo 1)
run "worktree: edit main src blocks"           "$R1" file_path "$R1/src/foo.ts"          2
run "worktree: edit main nested src blocks"    "$R1" file_path "$R1/src/a/b/c.ts"        2
run "worktree: edit main tests blocks"         "$R1" file_path "$R1/tests/x.test.ts"     2
run "worktree: write NEW main src file blocks" "$R1" file_path "$R1/src/new/dir/n.ts"    2
run "worktree: NotebookEdit main src blocks"   "$R1" notebook_path "$R1/src/nb.ipynb"    2

# --- worktree present: editing INSIDE the worktree is allowed (correct place) ---
run "worktree: edit inside worktree passes"    "$R1" file_path "$R1/.worktrees/wt/src/foo.ts" 0

# --- worktree present: non-src/tests main files are not guarded ---
run "worktree: edit main docs passes"          "$R1" file_path "$R1/docs/x.md"           0
run "worktree: edit main README passes"        "$R1" file_path "$R1/README.md"           0

# --- defensive: ambiguous inputs fail OPEN ---
run "worktree: relative path from main blocks" "$R1" file_path "src/foo.ts"              2
run "worktree: relative path from wt passes"   "$R1/.worktrees/wt" file_path "src/foo.ts" 0
run "worktree: empty path passes"              "$R1" file_path ""                        0
run "non-git absolute path passes"             "$R1" file_path "/tmp/$$/elsewhere.ts"    0

# --- Codex: ONE apply_patch call; every patched path is judged ---
# run_patch <name> <cwd> <patch text> <expect_exit> [tool_name]
run_patch() {
  local name="$1" cwd="$2" patch="$3" expect="$4" tool="${5:-apply_patch}" payload code
  payload=$(jq -nc --arg c "$patch" --arg d "$cwd" --arg t "$tool" \
    '{tool_name:$t, tool_input:{command:$c}, cwd:$d, turn_id:"t1", model:"m"}')
  set +e
  printf '%s' "$payload" | bash "$HOOK" >/dev/null 2>&1
  code=$?
  set -e
  if [ "$code" -eq "$expect" ]; then
    PASS=$((PASS + 1)); echo "ok   - $name (exit $code)"
  else
    FAIL=$((FAIL + 1)); echo "FAIL - $name (got $code, expected $expect)"
  fi
}
NL='
'
P_UPD="*** Begin Patch${NL}*** Update File: src/seed.ts${NL}@@${NL}+x${NL}*** End Patch"
run_patch "codex: update main src (relative) blocks"   "$R1" "$P_UPD" 2
run_patch "codex: same patch from the worktree passes" "$R1/.worktrees/wt" "$P_UPD" 0
run_patch "codex: add main tests (absolute) blocks"    "$R1/.worktrees/wt" \
  "*** Begin Patch${NL}*** Add File: $R1/tests/n.test.ts${NL}+x${NL}*** End Patch" 2
run_patch "codex: second path in main blocks"          "$R1/.worktrees/wt" \
  "*** Begin Patch${NL}*** Update File: src/seed.ts${NL}@@${NL}+x${NL}*** Delete File: $R1/src/seed.ts${NL}*** End Patch" 2
run_patch "codex: move into main src blocks"           "$R1/.worktrees/wt" \
  "*** Begin Patch${NL}*** Update File: src/seed.ts${NL}*** Move to: $R1/src/moved.ts${NL}@@${NL}+x${NL}*** End Patch" 2
run_patch "codex: .worktrees/.. escape blocks"         "$R1" \
  "*** Begin Patch${NL}*** Add File: .worktrees/../src/e.ts${NL}+x${NL}*** End Patch" 2
run_patch "codex: indented header blocks"              "$R1" \
  "*** Begin Patch${NL}  *** Add File: src/i.ts${NL}+x${NL}*** End Patch" 2
run_patch "codex: .worktrees dir inside main src blocks" "$R1" \
  "*** Begin Patch${NL}*** Add File: src/.worktrees/b.ts${NL}+x${NL}*** End Patch" 2
run "claude: .worktrees dir inside main src blocks" "$R1" file_path "$R1/src/.worktrees/b.ts" 2
run_patch "codex: main docs passes"                    "$R1" \
  "*** Begin Patch${NL}*** Add File: docs/d.md${NL}+x${NL}*** End Patch" 0
run_patch "codex: Bash printing a patch passes"        "$R1" "$P_UPD" 0 Bash
run_patch "codex: no worktree passes"                  "$R0" "$P_UPD" 0

rm -rf "$R0" "$R1"

echo "----"
echo "PASS=$PASS FAIL=$FAIL"
[ "$FAIL" -eq 0 ]
