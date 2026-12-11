#!/usr/bin/env bash
# =============================================================================
# deploy.sh - runs a new version of the application on this server.
#
# Usage:
#   ./deploy.sh <image-tag> [--simulate-failure]
#
# Steps:
#   1. If the running version is healthy, remember it as the rollback target.
#   2. Replace the running container with the new image.
#   3. Record the new version and remove old images.
#
# This script does NOT decide whether the new version is good: Jenkins checks
# that with health-check.sh and runs rollback.sh if the check fails.
#
# --simulate-failure (demo only) starts the new version with an invalid
# database host, so its health check fails and the rollback can be shown.
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=common.sh
source "$SCRIPT_DIR/common.sh"

trap 'log_error "Deployment stopped because of an error on line $LINENO."' ERR

NEW_TAG="${1:-}"
[[ -n "$NEW_TAG" ]] || die "Usage: $0 <image-tag> [--simulate-failure]"

EXTRA_ARGS=()
if [[ "${2:-}" == "--simulate-failure" ]]; then
  log_warn "SIMULATE FAILURE enabled: starting with an invalid database host (demo only)"
  EXTRA_ARGS+=(-e "DB_HOST=simulated-failure.invalid")
fi

require_command docker
require_command curl

log_info "===== Deploying $IMAGE_NAME:$NEW_TAG on $(hostname) ====="

# ---- 1. Remember the current version, but only if it is healthy ----
CURRENT_TAG="$(running_tag)"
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

# ---- 2. Start the new version ----
start_container "$NEW_TAG" ${EXTRA_ARGS[@]+"${EXTRA_ARGS[@]}"}

# ---- 3. Record state and tidy up ----
write_state current_version "$NEW_TAG"
record_history "$NEW_TAG"
cleanup_old_images

log_info "Deployment of $NEW_TAG finished. Current: $NEW_TAG | Rollback target: $(read_state previous_version | grep . || echo none)"
log_info "Next step: validate with health-check.sh"
