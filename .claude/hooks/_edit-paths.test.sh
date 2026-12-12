#!/usr/bin/env bash
# Harness for _edit-paths.sh: the paths a file-edit payload targets, for Claude
# Code (Edit / Write / NotebookEdit) and Codex (apply_patch).
# Run: bash .claude/hooks/_edit-paths.test.sh

set -u

. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/_edit-paths.sh"

pass=0; fail=0
NL='
'

# want <label> <payload json> <expected newline-joined output>
want() {
  local label="$1" json="$2" exp="$3" got
  got=$(hook_edit_paths "$json")
  if [ "$got" = "$exp" ]; then
    pass=$((pass + 1)); echo "ok   - $label"
  else
    fail=$((fail + 1)); printf 'FAIL - %s\n  got:      %s\n  expected: %s\n' "$label" "$got" "$exp"
  fi
}

T=$(cd "$(mktemp -d)" && pwd -P)
mkdir -p "$T/real" "$T/w"
ln -s "$T/real" "$T/link"

patch_payload() { jq -nc --arg c "$1" --arg t "${2:-apply_patch}" --arg d "$T/w" '{tool_name:$t, tool_input:{command:$c}, cwd:$d}'; }

want "claude: file_path" "{\"tool_input\":{\"file_path\":\"$T/w/a.ts\"}}" "$T/w/a.ts"
want "claude: notebook_path" "{\"tool_input\":{\"notebook_path\":\"$T/w/n.ipynb\"}}" "$T/w/n.ipynb"
want "claude: relative resolves against cwd" "{\"tool_input\":{\"file_path\":\"a.ts\"},\"cwd\":\"$T/w\"}" "$T/w/a.ts"
want "empty payload: nothing" '{}' ""

want "codex: every header kind" "$(patch_payload "*** Begin Patch${NL}*** Add File: a${NL}+x${NL}*** Update File: b${NL}*** Move to: c${NL}@@${NL}-y${NL}+z${NL}*** Delete File: d${NL}*** End Patch")" \
  "$T/w/a${NL}$T/w/b${NL}$T/w/c${NL}$T/w/d"
want "codex: indented header + CRLF" "$(patch_payload "*** Begin Patch${NL}  *** Add File: e"$'\r'"${NL}+x${NL}*** End Patch")" "$T/w/e"
want "codex: hunk context quoting a header is not a path" \
  "$(patch_payload "*** Begin Patch${NL}*** Update File: f${NL}@@${NL} *** Add File: quoted${NL}+x${NL}*** End Patch")" "$T/w/f"
want "codex: .. folded" "$(patch_payload "*** Begin Patch${NL}*** Add File: ../real/../g${NL}+x${NL}*** End Patch")" "$T/g"
want "codex: directory symlink followed" "$(patch_payload "*** Begin Patch${NL}*** Add File: $T/link/h${NL}+x${NL}*** End Patch")" "$T/real/h"
want "Bash printing a patch names no path" "$(patch_payload "*** Begin Patch${NL}*** Add File: i${NL}+x${NL}*** End Patch" Bash)" ""
want "shell text without Begin Patch names no path" "$(patch_payload "echo '*** Add File: j'")" ""

# Every character Rust's `str::trim` strips (Unicode White_Space), before the
# Begin line and before a header, in the C and a UTF-8 locale: Codex applies
# such a patch, so the path must be named.
for cp in 0009 000B 000C 0020 0085 00A0 1680 2000 2003 200A 2028 2029 202F 205F 3000; do
  for loc in C en_US.UTF-8; do
    payload=$(jq -nc --arg d "$T/w" --arg cp "$cp" '
      ("\"\\u" + $cp + "\"" | fromjson) as $w
      | {tool_name: "apply_patch", cwd: $d,
         tool_input: {command: ($w + "*** Begin Patch\n" + $w + "*** Add File: k\n+x\n*** End Patch")}}')
    LC_ALL=$loc want "U+$cp trimmed ($loc)" "$payload" "$T/w/k"
  done
done 2>/dev/null

rm -rf "$T"
echo "----"
echo "PASS=$pass FAIL=$fail"
[ "$fail" -eq 0 ]
