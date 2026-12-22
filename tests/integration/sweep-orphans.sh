#!/usr/bin/env bash
set -uo pipefail
REGION="${AWS_REGION:-us-east-1}"
DELETE=0
[ "${1:-}" = "--delete" ] || [ "${1:-}" = "-y" ] && DELETE=1

# Match full cdkrd tokens only: the cdkd project's resources must stay out of scope.
TOKEN='cdkrd|cdkdrift|cdkrealdrift'

found=0
failed=0

note() { printf '%s\n' "$*"; }
hit()  { found=$((found + 1)); }

list_active_stacks() {
  # DELETE_IN_PROGRESS counts as active: its members are not orphans yet.
  aws cloudformation list-stacks --region "$1" \
    --stack-status-filter CREATE_COMPLETE UPDATE_COMPLETE UPDATE_ROLLBACK_COMPLETE \
      ROLLBACK_COMPLETE CREATE_IN_PROGRESS UPDATE_IN_PROGRESS REVIEW_IN_PROGRESS \
      UPDATE_ROLLBACK_IN_PROGRESS DELETE_FAILED DELETE_IN_PROGRESS \
    --query 'StackSummaries[].StackName' --output text 2>/dev/null | tr '\t' '\n'
}

ACTIVE_STACKS="$(list_active_stacks "$REGION")"

# IAM is global, so guard roles against active stacks in every project region, not just $REGION.
IAM_REGIONS="${CDKRD_SWEEP_IAM_REGIONS:-$REGION us-east-1 us-west-2 ap-northeast-1}"
read -ra _iam_regions <<<"$IAM_REGIONS"
ACTIVE_STACKS_GLOBAL="$(
  printf '%s\n' "${_iam_regions[@]}" | sort -u | while IFS= read -r r; do
    [ -n "$r" ] && list_active_stacks "$r"
  done
)"

SENTINEL_STACKS=""
_gc="$(git -C "$(dirname "$0")" rev-parse --path-format=absolute --git-common-dir 2>/dev/null || true)"
if [ -n "$_gc" ]; then
  _root="$(dirname "$_gc")"
  SENTINEL_STACKS="$(cat "$_root"/.markgate-bughunt-pending.d/* "$_root/.markgate-bughunt-pending" 2>/dev/null \
    | grep -vE '^[[:space:]]*$' | grep -viF 'AUTODEPLOY' || true)"
fi

# Name matching misses truncated or service-derived physical names, so also protect actual stack
# members.
PROTECTED_STACKS="$(printf '%s\n%s\n' "$ACTIVE_STACKS_GLOBAL" "$SENTINEL_STACKS" | grep -vE '^[[:space:]]*$' | sort -u)"
MEMBER_IDS="$(
  printf '%s\n' "${_iam_regions[@]}" | sort -u | while IFS= read -r r; do
    [ -n "$r" ] || continue
    printf '%s\n' "$PROTECTED_STACKS" | while IFS= read -r s; do
      [ -n "$s" ] || continue
      aws cloudformation list-stack-resources --stack-name "$s" --region "$r" \
        --query 'StackResourceSummaries[].PhysicalResourceId' --output text 2>/dev/null | tr '\t' '\n'
    done
  done | grep -vE '^[[:space:]]*$' | sort -u
)"
is_member() { [ -n "$MEMBER_IDS" ] && printf '%s\n' "$MEMBER_IDS" | grep -qFx "$1"; }

stack_is_active() {
  [ -n "$1" ] || return 1
  printf '%s\n%s\n' "$ACTIVE_STACKS_GLOBAL" "$PROTECTED_STACKS" | grep -viE '^[[:space:]]*$' \
    | grep -qiFx "$1"
}

# Match case-insensitively: AWS lowercases many physical names, and a miss would delete a live
# resource.
_name_backed_by() {
  local name stacks="$2" s
  name="$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')"
  for s in $stacks; do
    [ -n "$s" ] || continue
    s="$(printf '%s' "$s" | tr '[:upper:]' '[:lower:]')"
    case "$name" in *"$s"*) return 0 ;; esac
  done
  return 1
}
is_backed()        { is_member "$1" || _name_backed_by "$1" "$ACTIVE_STACKS"; }
is_backed_global() { is_member "$1" || _name_backed_by "$1" "$ACTIVE_STACKS_GLOBAL"; }

# Also protect young resources: a live one with a truncated or hyphenated name can miss the name
# match.
MIN_AGE_HOURS="${CDKRD_SWEEP_MIN_AGE_HOURS:-2}"
NOW_EPOCH="$(date -u +%s)"
to_epoch() {
  local ts="$1" core e
  case "$ts" in ''|None|null) echo 0; return ;; esac
  printf '%s' "$ts" | grep -qE '^[0-9]{13}$' && { echo $(( ts / 1000 )); return; }
  printf '%s' "$ts" | grep -qE '^[0-9]{10}$' && { echo "$ts"; return; }
  e=$(date -u -d "$ts" +%s 2>/dev/null) && { echo "$e"; return; }   # GNU (Linux/CI)
  core="${ts%%.*}"; core="${core%%+*}"; core="${core%Z}"
  e=$(date -u -j -f "%Y-%m-%dT%H:%M:%S" "$core" +%s 2>/dev/null) && { echo "$e"; return; }  # BSD (macOS)
  echo 0
}
# Fail-safe: an unparseable or missing timestamp counts as young, so it is never deleted.
too_young() {
  local created; created="$(to_epoch "$1")"
  [ "$created" -eq 0 ] && return 0
  [ $(( NOW_EPOCH - created )) -lt $(( MIN_AGE_HOURS * 3600 )) ]
}

# The tagging API index lags deletion. Return 0 only when provably gone; any ambiguity must return
# 1.
resource_gone() {
  local arn="$1" svc id err
  svc="$(printf '%s' "$arn" | cut -d: -f3)"
  case "$svc" in
    cognito-idp)
      id="${arn##*/}"
      [ -n "$id" ] || return 1
      err="$(aws cognito-idp describe-user-pool --user-pool-id "$id" --region "$REGION" 2>&1 >/dev/null)" && return 1
      printf '%s' "$err" | grep -q 'ResourceNotFoundException' && return 0
      return 1
      ;;
    emr-serverless)
      # A deleted EMR Serverless application remains visible as TERMINATED for a while.
      id="${arn##*/}"
      [ -n "$id" ] || return 1
      local emrstate
      if ! emrstate="$(aws emr-serverless get-application --application-id "$id" --region "$REGION" \
        --query 'application.state' --output text 2>&1)"; then
        printf '%s' "$emrstate" | grep -q 'ResourceNotFoundException' && return 0
        return 1
      fi
      [ "$(printf '%s' "$emrstate" | tr -d '[:space:]')" = "TERMINATED" ] && return 0
      return 1
      ;;
    ec2)
      case "$arn" in
        *:vpc-endpoint/vpce-*)
          id="${arn##*/}"
          err="$(aws ec2 describe-vpc-endpoints --vpc-endpoint-ids "$id" --region "$REGION" 2>&1 >/dev/null)" && return 1
          printf '%s' "$err" | grep -q 'InvalidVpcEndpointId.NotFound' && return 0
          return 1
          ;;
        *:capacity-reservation/cr-*)
          id="${arn##*/}"
          local crstate
          if ! crstate="$(aws ec2 describe-capacity-reservations --capacity-reservation-ids "$id" --region "$REGION" \
            --query 'CapacityReservations[0].State' --output text 2>&1)"; then
            printf '%s' "$crstate" | grep -q 'NotFound' && return 0
            return 1
          fi
          case "$(printf '%s' "$crstate" | tr -d '[:space:]')" in
            cancelled | expired) return 0 ;;
          esac
          return 1
          ;;
        *:instance/i-*)
          id="${arn##*/}"
          local out state
          if ! out="$(aws ec2 describe-instances --instance-ids "$id" --region "$REGION" \
            --query 'Reservations[].Instances[].State.Name' --output text 2>&1)"; then
            printf '%s' "$out" | grep -q 'InvalidInstanceID.NotFound' && return 0
            return 1
          fi
          state="$(printf '%s' "$out" | tr -d '[:space:]')"
          { [ -z "$state" ] || [ "$state" = "terminated" ]; } && return 0
          return 1
          ;;
        *:vpc-endpoint-service/vpce-svc-*)
          id="${arn##*/}"
          err="$(aws ec2 describe-vpc-endpoint-service-configurations --service-ids "$id" --region "$REGION" 2>&1 >/dev/null)" && return 1
          printf '%s' "$err" | grep -q 'InvalidVpcEndpointServiceId.NotFound' && return 0
          return 1
          ;;
        *:volume/vol-*)
          id="${arn##*/}"
          err="$(aws ec2 describe-volumes --volume-ids "$id" --region "$REGION" 2>&1 >/dev/null)" && return 1
          printf '%s' "$err" | grep -q 'InvalidVolume.NotFound' && return 0
          return 1
          ;;
        *:subnet/subnet-*)
          id="${arn##*/}"
          err="$(aws ec2 describe-subnets --subnet-ids "$id" --region "$REGION" 2>&1 >/dev/null)" && return 1
          printf '%s' "$err" | grep -q 'InvalidSubnetID.NotFound' && return 0
          return 1
          ;;
        *:natgateway/nat-*)
          id="${arn##*/}"
          local nst
          nst="$(aws ec2 describe-nat-gateways --nat-gateway-ids "$id" --region "$REGION" \
            --query 'NatGateways[0].State' --output text 2>/dev/null)" || return 0
          { [ "$nst" = "deleted" ] || [ "$nst" = "deleting" ] || [ "$nst" = "None" ]; } && return 0
          return 1
          ;;
        *:vpn-gateway/vgw-*)
          id="${arn##*/}"
          local vgst
          vgst="$(aws ec2 describe-vpn-gateways --vpn-gateway-ids "$id" --region "$REGION" \
            --query 'VpnGateways[0].State' --output text 2>/dev/null)" || return 0
          { [ "$vgst" = "deleted" ] || [ "$vgst" = "deleting" ] || [ "$vgst" = "None" ]; } && return 0
          return 1
          ;;
        *:vpn-connection/vpn-*)
          id="${arn##*/}"
          local vcst
          vcst="$(aws ec2 describe-vpn-connections --vpn-connection-ids "$id" --region "$REGION" \
            --query 'VpnConnections[0].State' --output text 2>/dev/null)" || return 0
          { [ "$vcst" = "deleted" ] || [ "$vcst" = "deleting" ] || [ "$vcst" = "None" ]; } && return 0
          return 1
          ;;
        *:customer-gateway/cgw-*)
          id="${arn##*/}"
          local cgst
          cgst="$(aws ec2 describe-customer-gateways --customer-gateway-ids "$id" --region "$REGION" \
            --query 'CustomerGateways[0].State' --output text 2>/dev/null)" || return 0
          { [ "$cgst" = "deleted" ] || [ "$cgst" = "deleting" ] || [ "$cgst" = "None" ]; } && return 0
          return 1
          ;;
        *:transit-gateway/tgw-*)
          id="${arn##*/}"
          local tgst
          tgst="$(aws ec2 describe-transit-gateways --transit-gateway-ids "$id" --region "$REGION" \
            --query 'TransitGateways[0].State' --output text 2>/dev/null)" || return 0
          { [ "$tgst" = "deleted" ] || [ "$tgst" = "deleting" ] || [ "$tgst" = "None" ]; } && return 0
          return 1
          ;;
        *:transit-gateway-attachment/tgw-attach-*)
          id="${arn##*/}"
          local tast
          tast="$(aws ec2 describe-transit-gateway-attachments --transit-gateway-attachment-ids "$id" \
            --region "$REGION" --query 'TransitGatewayAttachments[0].State' --output text 2>/dev/null)" || return 0
          { [ "$tast" = "deleted" ] || [ "$tast" = "deleting" ] || [ "$tast" = "None" ]; } && return 0
          return 1
          ;;
        *:transit-gateway-route-table/tgw-rtb-*)
          id="${arn##*/}"
          local trst
          trst="$(aws ec2 describe-transit-gateway-route-tables --transit-gateway-route-table-ids "$id" \
            --region "$REGION" --query 'TransitGatewayRouteTables[0].State' --output text 2>/dev/null)" || return 0
          { [ "$trst" = "deleted" ] || [ "$trst" = "deleting" ] || [ "$trst" = "None" ]; } && return 0
          return 1
          ;;
        *) return 1 ;;
      esac
      ;;
    ecs)
      # ECS keeps deleted resources visible as INACTIVE, and the tag index still returns them.
      case "$arn" in
        *:task-definition/*)
          local st
          st="$(aws ecs describe-task-definition --task-definition "${arn##*task-definition/}" \
            --region "$REGION" --query 'taskDefinition.status' --output text 2>/dev/null)" || return 0
          [ "$st" = "INACTIVE" ] && return 0
          return 1
          ;;
        *:service/*)
          local rest cluster service out
          rest="${arn##*:service/}"; cluster="${rest%%/*}"; service="${rest#*/}"
          [ -n "$cluster" ] && [ -n "$service" ] || return 1
          out="$(aws ecs describe-services --cluster "$cluster" --services "$service" \
            --region "$REGION" --query 'services[0].status' --output text 2>/dev/null)" || return 0
          { [ "$out" = "INACTIVE" ] || [ "$out" = "None" ]; } && return 0
          return 1
          ;;
        *:cluster/*)
          local cst
          cst="$(aws ecs describe-clusters --clusters "${arn##*/}" --region "$REGION" \
            --query 'clusters[0].status' --output text 2>/dev/null)" || return 0
          { [ "$cst" = "INACTIVE" ] || [ "$cst" = "None" ]; } && return 0
          return 1
          ;;
        *) return 1 ;;
      esac
      ;;
    kms)
      case "$arn" in
        *:key/*)
          local kst
          kst="$(aws kms describe-key --key-id "${arn##*/}" --region "$REGION" \
            --query 'KeyMetadata.KeyState' --output text 2>/dev/null)" || {
              return 0
            }
          { [ "$kst" = "PendingDeletion" ] || [ "$kst" = "PendingReplicaDeletion" ]; } && return 0
          return 1
          ;;
        *) return 1 ;;
      esac
      ;;
    batch)
      # Batch has no job definition delete: deregistered ones stay INACTIVE and tagged.
      case "$arn" in
        *:job-definition/*)
          local bst
          bst="$(aws batch describe-job-definitions --job-definitions "$arn" \
            --region "$REGION" --query 'jobDefinitions[0].status' --output text 2>/dev/null)" || return 0
          { [ "$bst" = "INACTIVE" ] || [ "$bst" = "None" ]; } && return 0
          return 1
          ;;
        *) return 1 ;;
      esac
      ;;
    rds)
      case "$arn" in
        *:snapshot:*)
          id="${arn#*:snapshot:}"
          [ -n "$id" ] || return 1
          err="$(aws rds describe-db-snapshots --db-snapshot-identifier "$id" \
            --region "$REGION" --query 'DBSnapshots[0].Status' --output text 2>&1)" || {
              printf '%s' "$err" | grep -q 'DBSnapshotNotFound' && return 0
              return 1
            }
          [ "$err" = "None" ] && return 0
          return 1
          ;;
        *) return 1 ;;
      esac
      ;;
    *)
      return 1 ;;
  esac
}

sweep_one() {
  local kind="$1" name="$2"; shift 2
  if is_backed "$name"; then
    note "  SKIP (active-stack member): $kind $name"
    return
  fi
  hit
  if [ "$DELETE" -eq 1 ]; then
    if "$@" >/dev/null 2>&1; then
      note "  DELETED: $kind $name"
    else
      note "  FAILED:  $kind $name"
      failed=$((failed + 1))
    fi
  else
    note "  ORPHAN (dry-run): $kind $name"
  fi
}

note "=== cdk-real-drift orphan sweep (region=$REGION, delete=$DELETE) ==="

note "--- Kinesis streams ---"
for s in $(aws kinesis list-streams --region "$REGION" --query 'StreamNames' --output text 2>/dev/null | tr '\t' '\n' | grep -Ei "$TOKEN"); do
  sweep_one Kinesis "$s" aws kinesis delete-stream --stream-name "$s" --enforce-consumer-deletion --region "$REGION"
done

note "--- DynamoDB tables ---"
for t in $(aws dynamodb list-tables --region "$REGION" --query 'TableNames' --output text 2>/dev/null | tr '\t' '\n' | grep -Ei "$TOKEN"); do
  sweep_one DynamoDB "$t" aws dynamodb delete-table --table-name "$t" --region "$REGION"
done

note "--- RDS instances ---"
for d in $(aws rds describe-db-instances --region "$REGION" --query 'DBInstances[].DBInstanceIdentifier' --output text 2>/dev/null | tr '\t' '\n' | grep -Ei "$TOKEN"); do
  sweep_one RDS-instance "$d" aws rds delete-db-instance --db-instance-identifier "$d" --skip-final-snapshot --delete-automated-backups --region "$REGION"
done

note "--- RDS clusters ---"
for c in $(aws rds describe-db-clusters --region "$REGION" --query 'DBClusters[].DBClusterIdentifier' --output text 2>/dev/null | tr '\t' '\n' | grep -Ei "$TOKEN"); do
  sweep_one RDS-cluster "$c" aws rds delete-db-cluster --db-cluster-identifier "$c" --skip-final-snapshot --region "$REGION"
done

note "--- EFS file systems ---"
while IFS=$'\t' read -r fsid name; do
  [ -n "$fsid" ] || continue
  printf '%s' "$name" | grep -Eqi "$TOKEN" || continue
  sweep_one EFS "$name($fsid)" aws efs delete-file-system --file-system-id "$fsid" --region "$REGION"
done < <(aws efs describe-file-systems --region "$REGION" --query 'FileSystems[].[FileSystemId,Name]' --output text 2>/dev/null)

note "--- Secrets (force, no recovery) ---"
for s in $(aws secretsmanager list-secrets --include-planned-deletion --region "$REGION" --query 'SecretList[].Name' --output text 2>/dev/null | tr '\t' '\n' | grep -Ei "$TOKEN"); do
  sweep_one Secret "$s" aws secretsmanager delete-secret --secret-id "$s" --force-delete-without-recovery --region "$REGION"
done

note "--- CloudWatch log groups ---"
while IFS=$'\t' read -r g created; do
  [ -n "$g" ] || continue
  printf '%s' "$g" | grep -Eqi "$TOKEN" || continue
  if too_young "$created"; then
    note "  SKIP (younger than ${MIN_AGE_HOURS}h — likely an in-flight deploy): LogGroup $g"
    continue
  fi
  sweep_one LogGroup "$g" aws logs delete-log-group --log-group-name "$g" --region "$REGION"
done < <(aws logs describe-log-groups --region "$REGION" --query 'logGroups[].[logGroupName,creationTime]' --output text 2>/dev/null)

iam_role_teardown() {
  local r="$1" p ip
  for p in $(aws iam list-attached-role-policies --role-name "$r" --query 'AttachedPolicies[].PolicyArn' --output text 2>/dev/null); do
    aws iam detach-role-policy --role-name "$r" --policy-arn "$p" >/dev/null 2>&1 || return 1
  done
  for p in $(aws iam list-role-policies --role-name "$r" --query 'PolicyNames[]' --output text 2>/dev/null); do
    aws iam delete-role-policy --role-name "$r" --policy-name "$p" >/dev/null 2>&1 || return 1
  done
  for ip in $(aws iam list-instance-profiles-for-role --role-name "$r" --query 'InstanceProfiles[].InstanceProfileName' --output text 2>/dev/null); do
    aws iam remove-role-from-instance-profile --instance-profile-name "$ip" --role-name "$r" >/dev/null 2>&1 || true
  done
  aws iam delete-role --role-name "$r" >/dev/null 2>&1
}

note "--- IAM roles (global) ---"
while IFS=$'\t' read -r r created; do
  [ -n "$r" ] || continue
  printf '%s' "$r" | grep -Eqi "$TOKEN" || continue
  if is_backed_global "$r"; then
    note "  SKIP (active-stack member, any region): IAM-role $r"
    continue
  fi
  if too_young "$created"; then
    note "  SKIP (younger than ${MIN_AGE_HOURS}h — likely an in-flight deploy): IAM-role $r"
    continue
  fi
  hit
  if [ "$DELETE" -eq 1 ]; then
    if iam_role_teardown "$r"; then note "  DELETED: IAM-role $r"; else note "  FAILED:  IAM-role $r"; failed=$((failed + 1)); fi
  else
    note "  ORPHAN (dry-run): IAM-role $r"
  fi
done < <(aws iam list-roles --query 'Roles[].[RoleName,CreateDate]' --output text 2>/dev/null)

note "--- IAM instance profiles (global) ---"
while IFS=$'\t' read -r ipf created; do
  [ -n "$ipf" ] || continue
  printf '%s' "$ipf" | grep -Eqi "$TOKEN" || continue
  if is_backed_global "$ipf"; then
    note "  SKIP (active-stack member, any region): InstanceProfile $ipf"
    continue
  fi
  if too_young "$created"; then
    note "  SKIP (younger than ${MIN_AGE_HOURS}h — likely an in-flight deploy): InstanceProfile $ipf"
    continue
  fi
  hit
  if [ "$DELETE" -eq 1 ]; then
    for rr in $(aws iam get-instance-profile --instance-profile-name "$ipf" --query 'InstanceProfile.Roles[].RoleName' --output text 2>/dev/null); do
      aws iam remove-role-from-instance-profile --instance-profile-name "$ipf" --role-name "$rr" >/dev/null 2>&1 || true
    done
    if aws iam delete-instance-profile --instance-profile-name "$ipf" >/dev/null 2>&1; then
      note "  DELETED: InstanceProfile $ipf"
    else
      note "  FAILED:  InstanceProfile $ipf"; failed=$((failed + 1))
    fi
  else
    note "  ORPHAN (dry-run): InstanceProfile $ipf"
  fi
done < <(aws iam list-instance-profiles --query 'InstanceProfiles[].[InstanceProfileName,CreateDate]' --output text 2>/dev/null)

# Report only, never auto-delete: these are arbitrary types that each need their own API.
note "--- Tagged ephemeral resources (generic, any type) ---"
# is_member matches bare physical ids but the tagging API returns ARNs, so also read the
# stack-name tag.
while IFS=$'\t' read -r arn cfn_stack; do
  [ -n "$arn" ] || continue
  if [ "$cfn_stack" != "None" ] && stack_is_active "$cfn_stack"; then
    note "  SKIP (active-stack member via aws:cloudformation:stack-name=$cfn_stack): $arn"
    continue
  fi
  if is_backed "$arn" || is_backed_global "$arn"; then
    note "  SKIP (active-stack member): $arn"
    continue
  fi
  if resource_gone "$arn"; then
    note "  SKIP (tagged mapping for an already-deleted resource — RGT tag-index lag): $arn"
    continue
  fi
  hit
  failed=$((failed + 1)) # unresolved by this script → keep verify RED until handled
  note "  ORPHAN (needs manual delete — delstack/console): $arn"
done < <(aws resourcegroupstaggingapi get-resources --region "$REGION" \
  --tag-filters Key=cdkrd:ephemeral,Values=1 \
  --query 'ResourceTagMappingList[].[ResourceARN, Tags[?Key==`aws:cloudformation:stack-name`].Value | [0]]' \
  --output text 2>/dev/null)

note "=== summary: $found orphan(s) found, $failed delete failure(s) ==="
if [ "$found" -eq 0 ]; then
  note "SWEEP CLEAN"
fi
[ "$failed" -eq 0 ] || exit 1
