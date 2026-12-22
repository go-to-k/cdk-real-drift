#!/usr/bin/env bash
set -e

# Without a UTF-8 locale, tmux renders multibyte glyphs as `_`.
export LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8

DEMO_DIR="$(cd "$(dirname "$0")" && pwd)"
CONF="$DEMO_DIR/tmux-clean.conf"

tmux kill-session -t demo 2>/dev/null || true

CDKRD_BIN="$(cd "$DEMO_DIR/.." && pwd)/dist/cli.js"
SHADOW_BIN="$(mktemp -d)"
printf '#!/usr/bin/env bash\nexec node "%s" "$@"\n' "$CDKRD_BIN" >"$SHADOW_BIN/cdkrd"
chmod +x "$SHADOW_BIN/cdkrd"
export PATH="$SHADOW_BIN:$PATH"
trap 'rm -rf "$SHADOW_BIN"' EXIT

# Pre-synth once: two concurrent synths into cdk.out collide.
(cd "$DEMO_DIR" && cdk synth --all >/dev/null 2>&1)

ENV='FORCE_COLOR=1 COLORTERM=truecolor'

# The demo stack pins no env, so AWS_REGION must be exported for cdkrd.
LEFT_CMD="echo '\$ cdkrd check -a cdk.out'; echo; $ENV cdkrd check -a cdk.out"
RIGHT_CMD="echo '\$ cdk drift -a cdk.out'; echo; $ENV npx cdk drift -a cdk.out"

tmux -f "$CONF" new-session -d -s demo -x 230 -y 40 -c "$DEMO_DIR" "bash -c \"$LEFT_CMD; sleep 9999\""
tmux select-pane -t demo:0.0 -T '#[fg=#a6e3a1,bold]  cdkrd ─ reads the FULL live model '
tmux split-window -h -t demo:0.0 -c "$DEMO_DIR" "bash -c \"$RIGHT_CMD; sleep 9999\""
tmux select-pane -t demo:0.1 -T '#[fg=#f38ba8,bold]  cdk drift ─ declared properties only '
tmux attach -t demo
