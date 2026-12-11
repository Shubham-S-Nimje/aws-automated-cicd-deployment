#!/usr/bin/env bash
# =============================================================================
# deploy.sh - runs a new version of the application on this server.
#
# Usage:
#   ./deploy.sh <image-tag> [--simulate-failure]
#
# Steps:
#   1. Pre-check: start the new image as a separate "candidate" container on
#      127.0.0.1:CANDIDATE_PORT (only reachable from this server) and run
#      health-check.sh against it. The live container keeps serving traffic.
#      If the candidate is not healthy, stop here: the live container is untouched.
#   2. If the running version is healthy, remember it as the rollback target.
#   3. Replace the live container with the new image.
#   4. Record the new version and remove old images.
#
# Jenkins then validates the live container with health-check.sh and runs
# rollback.sh if that final check fails.
#
# Exit codes (used by Jenkins to decide whether a rollback is needed):
#   0  the new version is live
#   3  the new version was rejected BEFORE going live; the running container
#      was not changed, so there is nothing to roll back
#   1  an error happened after the live container was replaced
#
# --simulate-failure (demo only): the new version passes the pre-check, then
# goes live with an invalid database host. This imitates a fault that only
# appears after go-live, so Jenkins' validation fails and the rollback runs.
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=common.sh
source "$SCRIPT_DIR/common.sh"

CANDIDATE_NAME="$CONTAINER_NAME-candidate"
CANDIDATE_PORT="${CANDIDATE_PORT:-3001}"
PRECHECK_ATTEMPTS="${PRECHECK_ATTEMPTS:-12}"   # 12 x 5 s = up to 1 minute
PRECHECK_INTERVAL="${PRECHECK_INTERVAL:-5}"
LIVE_CHANGED=false

trap 'log_error "Deployment stopped because of an error on line $LINENO."' ERR

# Always remove the candidate container. If the script fails before the live
# container was touched, exit with code 3 so Jenkins does not roll back.
on_exit() {
  local code=$?
  docker rm -f "$CANDIDATE_NAME" > /dev/null 2>&1 || true
  if [[ $code -ne 0 && "$LIVE_CHANGED" == "false" ]]; then
    log_warn "The running version was NOT changed."
    exit 3
  fi
}
trap on_exit EXIT

NEW_TAG="${1:-}"
[[ -n "$NEW_TAG" ]] || die "Usage: $0 <image-tag> [--simulate-failure]"

EXTRA_ARGS=()
if [[ "${2:-}" == "--simulate-failure" ]]; then
  log_warn "SIMULATE FAILURE enabled: the live container will use an invalid database host (demo only)"
  EXTRA_ARGS+=(-e "DB_HOST=simulated-failure.invalid")
fi

require_command docker
require_command curl

log_info "===== Deploying $IMAGE_NAME:$NEW_TAG on $(hostname) ====="

# ---- 1. Pre-check the new version next to the live one ----
log_info "Pre-check: starting $NEW_TAG as '$CANDIDATE_NAME' on 127.0.0.1:$CANDIDATE_PORT (the live container keeps running)"
# The ( ) subshell changes the name, port and restart policy for the candidate only.
# shellcheck disable=SC2030,SC2034
( CONTAINER_NAME="$CANDIDATE_NAME"; HOST_PORT="127.0.0.1:$CANDIDATE_PORT"; RESTART_POLICY=no; start_container "$NEW_TAG" ) \
  || die "Could not start version $NEW_TAG for the pre-check."

if ! "$SCRIPT_DIR/health-check.sh" "http://localhost:$CANDIDATE_PORT/api/health" "$PRECHECK_ATTEMPTS" "$PRECHECK_INTERVAL" "$NEW_TAG"; then
  log_error "Pre-check FAILED. Last log lines of the new version:"
  docker logs --tail 15 "$CANDIDATE_NAME" 2>&1 | sed 's/^/    /' || true
  die "Version $NEW_TAG was rejected before going live."
fi
docker rm -f "$CANDIDATE_NAME" > /dev/null
log_info "Pre-check PASSED: version $NEW_TAG is healthy."

# ---- 2. Remember the current version, but only if it is healthy ----
CURRENT_TAG="$(running_tag)"
# HOST_PORT below is the live port; the candidate's port only existed inside the ( ) above.
# shellcheck disable=SC2031
if [[ -z "$CURRENT_TAG" ]]; then
  log_warn "No existing container found: this is the first deployment, so there is no rollback target yet."
elif [[ "$CURRENT_TAG" == "$NEW_TAG" ]]; then
  log_info "Version $NEW_TAG is already deployed; it will be redeployed."
elif "$SCRIPT_DIR/health-check.sh" "http://localhost:$HOST_PORT/api/health" 1 0 > /dev/null; then
  write_state previous_version "$CURRENT_TAG"
  log_info "Saved running version $CURRENT_TAG (healthy) as the rollback target."
else
  log_warn "Running version $CURRENT_TAG is not healthy, so it is NOT saved as a rollback target."
  log_warn "Rollback target stays: $(read_state previous_version | grep . || echo none)"
fi

# ---- 3. Replace the live container ----
LIVE_CHANGED=true
start_container "$NEW_TAG" ${EXTRA_ARGS[@]+"${EXTRA_ARGS[@]}"}

# ---- 4. Record state and tidy up ----
write_state current_version "$NEW_TAG"
record_history "$NEW_TAG"
cleanup_old_images

log_info "Deployment of $NEW_TAG finished. Current: $NEW_TAG | Rollback target: $(read_state previous_version | grep . || echo none)"
log_info "Next step: validate with health-check.sh"
