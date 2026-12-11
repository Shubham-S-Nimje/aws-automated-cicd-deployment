#!/usr/bin/env bash
# =============================================================================
# health-check.sh - checks that the application answers /api/health correctly.
#
# Usage:
#   ./health-check.sh [URL] [ATTEMPTS] [INTERVAL_SECONDS] [EXPECTED_VERSION]
#
# Examples:
#   ./health-check.sh                                   # http://localhost/api/health
#   ./health-check.sh http://localhost/api/health 12 5 15-a1b2c3d
#
# Passes (exit 0) when the endpoint returns HTTP 200 with "status":"healthy"
# and, if EXPECTED_VERSION is given, reports that exact version.
# Fails (exit 1) when no attempt succeeds.
#
# Used by Jenkins to validate a new deployment, and by rollback.sh to confirm
# the restored version works. (The ALB runs its own separate health checks.)
# =============================================================================
set -uo pipefail

URL="${1:-http://localhost:${HOST_PORT:-80}/api/health}"
ATTEMPTS="${2:-12}"
INTERVAL="${3:-5}"
EXPECTED_VERSION="${4:-}"

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') [$1] [health-check.sh] ${*:2}"; }

command -v curl > /dev/null 2>&1 || { log ERROR "curl is not installed."; exit 1; }

log INFO "Checking $URL (up to $ATTEMPTS attempts, every ${INTERVAL}s)${EXPECTED_VERSION:+, expecting version $EXPECTED_VERSION}"

for ((attempt = 1; attempt <= ATTEMPTS; attempt++)); do
  # Body and HTTP status code, separated by a newline. "000" = no connection.
  response="$(curl -s --max-time 5 -w $'\n%{http_code}' "$URL" 2> /dev/null)" || response=$'\n000'
  code="${response##*$'\n'}"
  body="${response%$'\n'*}"

  if [[ "$code" == "200" && "$body" == *'"status":"healthy"'* ]]; then
    if [[ -z "$EXPECTED_VERSION" || "$body" == *"\"version\":\"$EXPECTED_VERSION\""* ]]; then
      log INFO "PASSED on attempt $attempt: $body"
      exit 0
    fi
    log WARN "Attempt $attempt/$ATTEMPTS: healthy, but not the expected version yet: $body"
  else
    log WARN "Attempt $attempt/$ATTEMPTS: HTTP $code ${body:+- $body}"
  fi

  if ((attempt < ATTEMPTS)); then sleep "$INTERVAL"; fi
done

log ERROR "FAILED: $URL did not report a healthy${EXPECTED_VERSION:+ $EXPECTED_VERSION} application after $ATTEMPTS attempts."
exit 1
