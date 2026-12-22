#!/usr/bin/env bash
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
cd "$HERE"
STACK=CdkRealDriftIntegAtDefault
REGION="${AWS_REGION:-us-east-1}"
CLI="node $ROOT/dist/cli.js"

cleanup() {
  echo "--- cleanup ---"
  delstack cdk -a cdk.out -r "$REGION" -f -y >/dev/null 2>&1 || npx cdk destroy -f "$STACK" >/dev/null 2>&1 || true
  rm -rf .cdkrd cdk.out
}
trap cleanup EXIT

fail() { echo "INTEG FAIL: $*"; exit 1; }

echo "=== build cdk-real-drift ==="
(cd "$ROOT" && vp run build) || fail "build"

echo "=== deploy fixture ==="
npx cdk deploy -f "$STACK" --require-approval never || fail "deploy"

echo "=== check (no baseline): at-default values must be FOLDED, not in the body ==="
$CLI check "$STACK" --region "$REGION" | tee /tmp/cdkrd-atdef-fold.out
grep -q "atDefault=" /tmp/cdkrd-atdef-fold.out || fail "no atDefault fold count in the info: footer"
for p in PublicAccessBlockConfiguration BucketEncryption OwnershipControls TracingConfig; do
  grep -q "$p" /tmp/cdkrd-atdef-fold.out \
    && fail "$p is at its AWS default but was listed in the body (KNOWN_DEFAULTS shape drift?)"
done

echo "=== check --show-all: the folded values must appear under At AWS Default ==="
$CLI check "$STACK" --region "$REGION" --show-all | tee /tmp/cdkrd-atdef-showall.out
grep -q "At AWS Default" /tmp/cdkrd-atdef-showall.out || fail "no At AWS Default section under --show-all"
for p in PublicAccessBlockConfiguration BucketEncryption TracingConfig; do
  grep -q "$p" /tmp/cdkrd-atdef-showall.out || fail "$p missing from the --show-all inventory"
done

echo "=== record (write baseline) ==="
$CLI record "$STACK" --region "$REGION" --yes || fail "record"

echo "=== check should be CLEAN right after record (at-default values fold, not drift) ==="
$CLI check "$STACK" --region "$REGION" --fail
[ $? -eq 0 ] || fail "expected CLEAN (exit 0) right after record"

echo "=== mutate Lambda TracingConfig PassThrough -> Active (out of band) ==="
FN_NAME="$(aws cloudformation describe-stack-resources --stack-name "$STACK" --region "$REGION" \
  --query "StackResources[?ResourceType=='AWS::Lambda::Function'].PhysicalResourceId" --output text)"
[ -n "$FN_NAME" ] || fail "could not resolve function physical id"
aws lambda update-function-configuration --function-name "$FN_NAME" \
  --tracing-config Mode=Active --region "$REGION" >/dev/null || fail "inject TracingConfig drift"
aws lambda wait function-updated --function-name "$FN_NAME" --region "$REGION" || true
sleep 5

echo "=== check must now DETECT the changed value (fold never hides a real change) ==="
$CLI check "$STACK" --region "$REGION" --fail | tee /tmp/cdkrd-atdef-drift.out
rc=${PIPESTATUS[0]}
[ "$rc" -eq 1 ] || fail "expected drift exit 1 after mutating TracingConfig, got $rc"
grep -q "TracingConfig" /tmp/cdkrd-atdef-drift.out || fail "TracingConfig change not reported"
grep -q "Active" /tmp/cdkrd-atdef-drift.out || fail "the changed value (Active) not in the report"

echo "INTEG PASS"
