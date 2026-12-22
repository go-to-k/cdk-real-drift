#!/usr/bin/env bash
# State lives at the main-tree root so this script and the gate hook agree on it from any
# worktree.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
GIT_COMMON_DIR="$(git -C "${SCRIPT_DIR}" rev-parse --path-format=absolute --git-common-dir 2>/dev/null || true)"
if [ -n "${GIT_COMMON_DIR}" ]; then
  REPO_ROOT="$(dirname "${GIT_COMMON_DIR}")"
else
  REPO_ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
fi
PENDING_DIR="${REPO_ROOT}/.markgate-bughunt-pending.d"
LEGACY_SENTINEL="${REPO_ROOT}/.markgate-bughunt-pending" # honored by gate; cleared by this owner
SWEEP="${REPO_ROOT}/tests/integration/sweep-orphans.sh"

owner_raw="${CDKRD_BUGHUNT_OWNER:-}"
if [ -z "${owner_raw}" ]; then
  owner_raw="$(git -C "${SCRIPT_DIR}" rev-parse --show-toplevel 2>/dev/null || pwd)"
fi
OWNER_KEY="$(printf '%s' "${owner_raw}" | sed 's#[^A-Za-z0-9._-]#_#g')"
OWNER_FILE="${PENDING_DIR}/${OWNER_KEY}"
# STAMP_DIR must stay outside PENDING_DIR: the gate hook counts every non-empty file there as
# pending stacks.
STAMP_DIR="${REPO_ROOT}/.markgate-bughunt-verified.d"
STAMP_FILE="${STAMP_DIR}/${OWNER_KEY}"

pending_state_hash() {
  { cat "${OWNER_FILE}" 2>/dev/null || true; cat "${LEGACY_SENTINEL}" 2>/dev/null || true; } |
    sort | cksum
}

cmd="${1:-}"
shift || true

case "${cmd}" in
  add)
    if [ "$#" -eq 0 ]; then
      echo "usage: bughunt-track.sh add <Stack> [<Stack> ...]" >&2
      exit 2
    fi
    mkdir -p "${PENDING_DIR}"
    touch "${OWNER_FILE}"
    for stack in "$@"; do
      if ! grep -qxF "${stack}" "${OWNER_FILE}" 2>/dev/null; then
        echo "${stack}" >>"${OWNER_FILE}"
      fi
    done
    rm -f "${STAMP_FILE}"
    echo "tracked $# stack(s) for owner ${OWNER_KEY}; bughunt-clean gate is now ARMED"
    ;;

  list)
    if [ "${1:-}" = "--all" ]; then
      shown=0
      if [ -d "${PENDING_DIR}" ]; then
        for f in "${PENDING_DIR}"/*; do
          [ -s "${f}" ] || continue
          while IFS= read -r stack; do
            [ -z "${stack}" ] && continue
            echo "$(basename "${f}"): ${stack}"
            shown=1
          done <"${f}"
        done
      fi
      if [ -s "${LEGACY_SENTINEL}" ]; then
        while IFS= read -r stack; do
          [ -z "${stack}" ] && continue
          echo "(legacy): ${stack}"
          shown=1
        done <"${LEGACY_SENTINEL}"
      fi
      [ "${shown}" -eq 1 ] || echo "(no tracked stacks)"
    elif [ -s "${OWNER_FILE}" ]; then
      cat "${OWNER_FILE}"
    else
      echo "(no tracked stacks for owner ${OWNER_KEY})"
    fi
    ;;

  verify)
    region="${AWS_REGION:-us-east-1}"
    while [ "$#" -gt 0 ]; do
      case "$1" in
        --region) region="$2"; shift 2 ;;
        *) echo "unknown arg: $1" >&2; exit 2 ;;
      esac
    done
    if [ ! -s "${OWNER_FILE}" ]; then
      echo "no tracked stacks for owner ${OWNER_KEY} — nothing to verify"
      exit 0
    fi
    fail=0
    while IFS= read -r stack; do
      [ -z "${stack}" ] && continue
      status="$(aws cloudformation describe-stacks --stack-name "${stack}" --region "${region}" \
        --query 'Stacks[0].StackStatus' --output text 2>/dev/null || echo "GONE")"
      if [ "${status}" = "GONE" ] || [ "${status}" = "DELETE_COMPLETE" ] || [ -z "${status}" ]; then
        echo "ok: ${stack} is gone (${status})"
      else
        echo "STILL PRESENT: stack ${stack} is ${status} — delete it (delstack cdk -a cdk.out -r ${region} -f -y)" >&2
        fail=1
      fi
    done <"${OWNER_FILE}"
    if [ -x "${SWEEP}" ]; then
      sweep_out="$(AWS_REGION="${region}" bash "${SWEEP}" 2>&1 || true)"
      if printf '%s\n' "${sweep_out}" | grep -q "SWEEP CLEAN"; then
        echo "ok: sweep-orphans.sh reports SWEEP CLEAN"
      else
        echo "ORPHANS REMAIN — sweep-orphans.sh did not report SWEEP CLEAN:" >&2
        printf '%s\n' "${sweep_out}" | tail -8 >&2
        echo "run: AWS_REGION=${region} bash ${SWEEP} --delete" >&2
        fail=1
      fi
    else
      echo "WARN: ${SWEEP} not found/executable — skipping orphan sweep" >&2
    fi
    if [ "${fail}" -ne 0 ]; then
      rm -f "${STAMP_FILE}"
      echo "verify FAILED — delete the remaining stacks/orphans before clearing the gate" >&2
      exit 1
    fi
    mkdir -p "${STAMP_DIR}"
    pending_state_hash >"${STAMP_FILE}"
    echo "verify OK — every tracked stack is gone and no orphans remain (clear is now authorized)"
    ;;

  clear)
    if [ -s "${OWNER_FILE}" ] || [ -s "${LEGACY_SENTINEL}" ]; then
      if [ "${CDKRD_BUGHUNT_FORCE_CLEAR:-}" = "1" ]; then
        echo "WARN: CDKRD_BUGHUNT_FORCE_CLEAR=1 — clearing WITHOUT a passing verify" >&2
      elif [ ! -s "${STAMP_FILE}" ] || [ "$(cat "${STAMP_FILE}")" != "$(pending_state_hash)" ]; then
        echo "REFUSED: the current pending set has no passing \`verify\` stamp — run" >&2
        echo "  ${BASH_SOURCE[0]} verify" >&2
        echo "first (or CDKRD_BUGHUNT_FORCE_CLEAR=1 if a verify is impossible)." >&2
        exit 1
      fi
    fi
    # Remove only this owner's files, never the whole dir: other owners' stacks may still be
    # pending.
    rm -f "${OWNER_FILE}" "${LEGACY_SENTINEL}" "${STAMP_FILE}"
    rmdir "${PENDING_DIR}" 2>/dev/null || true
    rmdir "${STAMP_DIR}" 2>/dev/null || true
    echo "cleared owner ${OWNER_KEY}; bughunt-clean gate is now RELEASED for this owner"
    ;;

  *)
    echo "usage: bughunt-track.sh {add|verify|clear|list} ..." >&2
    exit 2
    ;;
esac
