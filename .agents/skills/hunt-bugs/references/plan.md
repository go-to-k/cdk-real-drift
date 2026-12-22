<!-- Part of the /hunt-bugs skill. Stages 0–2. READ IN FULL when your run enters this stage. -->

## Workflow

### 0. Opening offline audits (free — run these BEFORE picking deploy targets)

Every hunt opens with the zero-cost sweeps; they regularly dissolve whole rounds with
zero deploys, or hand you a confirmed bug before the first deploy:

- **New-pin off-flip audit over the diff window since the last hunt.** New truthy
  boolean pins arrive not only from hunts but from READER-projection fixes, so scan
  what LANDED, not just the historical tables (go-to-k/cdk-real-drift#1675):

  ```bash
  git log --since=<last-hunt-date> --oneline -- src/normalize/noise.ts src/diff/classify.ts
  git diff <last-hunt-commit>..HEAD -- src/normalize/noise.ts | grep -E "^\+.*: true"
  ```

  For every new `true` pin (standalone bool OR all-boolean object/leaf family), check
  it is paired with a `MEANINGFUL_WHEN_OFF` / `MEANINGFUL_WHEN_OFF_NESTED` gate; if
  not, prove the FN offline first — synthesize the current reader's projection into a
  harvested corpus case's `liveRaw`, flip to the ALL-off shape, assert findings. The
  all-boolean-object gotchas carry the mechanics and the exclusion tests
  (OOB-mutability, off-state read shape).

- **Corpus-first for any "unproven" table row**: before deploying to prove a
  variant-table row or a suspect default, grep `tests/corpus/*.json` for a case whose
  `liveRaw` already exhibits the value with a clean `expected` — harvested corpus IS
  live evidence, and "unexercised" claims are often wrong. Grep-verify.
- `bash scripts/measure-noise.sh` (§5.5) over the current corpus for fold candidates.

### 1. Worktree + build

Per AGENTS.md, never work in the main checkout:
`git worktree add .worktrees/<name> -b wt-<name> origin/main` →
`mise trust .worktrees/<name>/.mise.toml` → `pnpm install` → `vp run build` (the CLI
runs from `dist/`).

**That recipe is CWD-RELATIVE, so it applies only when this hunt was launched from the
MAIN checkout.** Launched from inside a linked worktree (an Orca/ADE workspace, a
stray `cd`), it NESTS a worktree inside one, and deleting the outer workspace takes
the inner directory, its uncommitted work and its git registration with it
(go-to-k/cdk-real-drift#1842). Settle the launch mode with the probe the `/work-issues`
skill holds (`references/launch-mode.md`) — it is the ONLY copy; do not re-implement
it. IN-PLACE means create no worktree: RECORD the probe's `LANE_TREE` and
`LAUNCH_BRANCH`, then follow that skill's `references/implement.md` §5-a IN-PLACE recipe
(ownership probes first, then a fresh branch off `origin/main` with `git -C`), and run
`pnpm install` + `vp run build` on the new branch so `dist/` matches it. A PR opened from
`LAUNCH_BRANCH` would delete the outer tool's remote branch on merge.

### 2. Scaffold fixtures + ARM the cleanup tracker

Add fixtures under `tests/integration/<name>/` — mirror an existing one (`app.ts` +
`cdk.json` + `package.json` + `verify.sh`). A clean-FP `verify.sh` is: deploy →
`record --yes` → `check --fail` MUST exit 0. Run `npm install` then `cdk synth` for
all fixtures in parallel FIRST — a synth-time TS error is free to catch, a half-failed
deploy is not.

**Before deploying, record every stack you are about to deploy into the sentinel.**
SCOPE it to THIS session so a parallel agent's live stacks never mix into a shared
owner file:

```bash
# env does not persist across tool calls — re-prefix each command
CDKRD_BUGHUNT_OWNER="session-${CODEX_THREAD_ID:-${CLAUDE_CODE_SESSION_ID:-$$}}" \
  .agents/skills/hunt-bugs/bughunt-track.sh add CdkRealDriftIntegS3Rich CdkRealDriftIntegVpcCommon ...
```

Run every later `bughunt-track.sh verify` / `clear` with the SAME
`CDKRD_BUGHUNT_OWNER` prefix, so you clear only YOUR own pending set. (The
`deploy-autoarm-gate` hook also arms a per-session `autoarm-<session>` token on any
deploy as a backstop, keyed by the same session id; the explicit `add`
gives the clearer message and the per-stack list.)

**Tag every fixture `cdkrd:ephemeral=1`** (`Tags.of(app).add('cdkrd:ephemeral','1')`
in `app.ts`) so the generic tag net in `tests/integration/sweep-orphans.sh` catches
any resource type it has no per-type rule for.
