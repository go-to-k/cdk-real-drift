#!/usr/bin/env bash
# worktree-guard.sh
#
# PreToolUse hook (Claude Code: Edit / Write / NotebookEdit; Codex: apply_patch,
# whose every patched path is judged). Blocks an edit to the MAIN
# checkout's `src/**` or `tests/**` while a development worktree exists under
# `.worktrees/`. Per AGENTS.md the main checkout is reserved for integration
# (`git checkout <branch> -- <files>` / pulls / PR plumbing) — all real work
# happens in a per-line-of-work worktree.
#
# Editing main directly while a worktree is active has repeatedly caused
# cross-session collisions: a session edits main's src, then a `cp`-recovery of
# those files into its worktree pulls ANOTHER session's freshly-MERGED work into
# its branch (the #408 contamination), and a `git checkout` in main can clobber a
# parallel session's staged work. This hook makes that foot-gun unreachable.
#
# Fail-OPEN by design: any ambiguity (no path, no git context, parse error, only
# the main worktree exists) passes through — the hook only blocks the one
# unambiguous foot-gun. A relative path (Codex patches name them) resolves
# against the payload's cwd.

set -u

input=$(cat 2>/dev/null || true)

# Every path the edit targets: Claude Code's `.tool_input.file_path` /
# `.notebook_path`, or each header of a Codex `apply_patch` (relative ones
# resolved against the payload cwd, `.`/`..` folded, symlinks followed).
# Fail CLOSED if the library cannot load: a guard that cannot read the payload
# must not wave an edit into the main checkout through.
_lib="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_edit-paths.sh"
if [ ! -r "$_lib" ]; then
  echo "Blocked: .claude/hooks/_edit-paths.sh is missing or unreadable, so worktree-guard cannot read the edit target." >&2
  exit 2
fi
# shellcheck source=/dev/null
. "$_lib"
if ! declare -F hook_edit_paths >/dev/null 2>&1; then
  echo "Blocked: .claude/hooks/_edit-paths.sh loaded but hook_edit_paths is undefined (truncated file?)." >&2
  exit 2
fi

canon() { (cd "$1" 2>/dev/null && pwd -P) || printf '%s' "$1"; }

# judge <absolute, normalised path> -> prints a block reason, or nothing.
judge() {
  local path="$1" probe main_root wt_count canon_main canon_probe rest canon_path top
  case "$path" in
    /*) ;;
    *) return 0 ;;
  esac

  # Resolve a git context from the nearest existing ancestor of the target (the
  # file itself may not exist yet for a Write of a new file / new dir).
  probe="$path"
  while [ ! -d "$probe" ] && [ "$probe" != "/" ]; do
    probe=$(dirname "$probe")
  done
  git -C "$probe" rev-parse --git-dir >/dev/null 2>&1 || return 0

  # The MAIN checkout root is the FIRST worktree git lists (the primary worktree),
  # and the worktree list is shared, so this is correct even from inside a worktree.
  main_root=$(git -C "$probe" worktree list --porcelain 2>/dev/null | awk '/^worktree /{print $2; exit}')
  [ -n "$main_root" ] || return 0

  # No collision risk unless at least one OTHER worktree exists.
  wt_count=$(git -C "$probe" worktree list --porcelain 2>/dev/null | grep -c '^worktree ')
  [ "${wt_count:-0}" -ge 2 ] || return 0

  # Canonicalize (resolve symlinks) so a /tmp -> /private/tmp style alias does not
  # defeat the prefix match. The target file may not exist yet, so canonicalize its
  # nearest existing ancestor (probe) and re-attach the remainder.
  canon_main=$(canon "$main_root")

  # An edit INSIDE a worktree is the CORRECT place — always allow. Decided by
  # the tree the target's nearest existing directory belongs to, not by a
  # `.worktrees` substring: `<main>/src/.worktrees/x.ts` is the main checkout.
  top=$(git -C "$probe" rev-parse --show-toplevel 2>/dev/null) || return 0
  [ "$(canon "$top")" = "$canon_main" ] || return 0
  canon_probe=$(canon "$probe")
  rest="${path#"$probe"}" # the part of the path below the existing ancestor
  canon_path="${canon_probe}${rest}"

  # Only guard the MAIN checkout's src/ and tests/ (where the foot-gun bites and
  # where a code/test collision actually matters).
  case "$canon_path" in
    "$canon_main"/src/*|"$canon_main"/tests/*) ;;
    *) return 0 ;;
  esac

  printf '%s (%s other worktree(s))\n' "${canon_path#"$canon_main"/}" "$((wt_count - 1))"
}

blocked=""
while IFS= read -r p; do
  [ -n "$p" ] || continue
  reason=$(judge "$p")
  [ -n "$reason" ] && blocked="${blocked}  ${reason}
"
done <<EOF_PATHS
$(hook_edit_paths "$input")
EOF_PATHS

[ -n "$blocked" ] || exit 0

{
  echo "Blocked by worktree-guard: editing the MAIN checkout while worktree(s) exist under .worktrees/:"
  printf '%s' "$blocked"
  echo "Per AGENTS.md, all src/** and tests/** work belongs in a worktree — the path must contain .worktrees/<name>. Editing main directly has caused cross-session collisions (e.g. a cp-recovery pulling another session's merged PR into your branch). Edit the file under .worktrees/<name>/ instead; the main checkout is for integration only (git checkout / pulls / PR plumbing)."
} >&2
exit 2
