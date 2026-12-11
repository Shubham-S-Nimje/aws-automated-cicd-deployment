#!/usr/bin/env bash
# =============================================================================
# rollback.sh - restores the previous working version on this server.
#
# Usage:
#   ./rollback.sh
#
# Steps:
#   1. Read the rollback target saved by deploy.sh (state/previous_version).
#   2. Replace the current (failed) container with that version.
#   3. Run health-check.sh to confirm the restored version works.
#
# Called automatically by Jenkins when validation fails, and can also be run
# by hand on the server.
# =============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=common.sh
source "$SCRIPT_DIR/common.sh"

trap 'log_error "Rollback stopped because of an error on line $LINENO."' ERR

require_command docker
require_command curl

FAILED_TAG="$(running_tag)"
PREVIOUS_TAG="$(read_state previous_version)"

log_info "===== Rolling back on $(hostname) ====="
log_info "Current (failed) version: ${FAILED_TAG:-none} | Rollback target: ${PREVIOUS_TAG:-none}"

if [[ -z "$PREVIOUS_TAG" ]]; then
  die "No previous working version is recorded (first deployment?). Manual action is needed."
fi

if [[ -n "$FAILED_TAG" && "$FAILED_TAG" != "$PREVIOUS_TAG" ]]; then
  write_state failed_version "$FAILED_TAG"
fi

start_container "$PREVIOUS_TAG"
write_state current_version "$PREVIOUS_TAG"
record_history "$PREVIOUS_TAG"

if "$SCRIPT_DIR/health-check.sh" "http://localhost:$HOST_PORT/api/health" 12 5 "$PREVIOUS_TAG"; then
  log_info "Rollback SUCCESSFUL: version $PREVIOUS_TAG is running and healthy."
else
  die "Rollback finished, but version $PREVIOUS_TAG is NOT healthy. Check 'docker logs $CONTAINER_NAME' and the database."
fi
