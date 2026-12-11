#!/usr/bin/env bash
# =============================================================================
# common.sh - shared settings and helper functions.
# Loaded by deploy.sh and rollback.sh (not meant to be run directly).
#
# Every setting can be overridden with an environment variable, e.g.
#   HOST_PORT=8080 ./deploy.sh 12-a1b2c3d
# =============================================================================

IMAGE_NAME="${IMAGE_NAME:-deployment-manager}"
CONTAINER_NAME="${CONTAINER_NAME:-deployment-manager}"
DEPLOY_DIR="${DEPLOY_DIR:-/opt/deployment-manager}"   # base folder on the EC2 server
ENV_FILE="${ENV_FILE:-$DEPLOY_DIR/app.env}"            # database settings (never in Git)
HOST_PORT="${HOST_PORT:-80}"                           # port the ALB sends traffic to
CONTAINER_PORT=3000                                    # port the app listens on inside the container
KEEP_IMAGES="${KEEP_IMAGES:-3}"                        # how many recent images to keep on disk
RESTART_POLICY="${RESTART_POLICY:-unless-stopped}"     # Docker restart policy of the app container
DOCKER_NETWORK="${DOCKER_NETWORK:-}"                   # optional, only needed for local testing

STATE_DIR="$DEPLOY_DIR/state"     # remembers current / previous versions
LOG_DIR="$DEPLOY_DIR/logs"
LOG_FILE="$LOG_DIR/deployments.log"

mkdir -p "$STATE_DIR" "$LOG_DIR"

# ---------- Logging ----------
log() {
  local level="$1"; shift
  local line
  line="$(date '+%Y-%m-%d %H:%M:%S') [$level] [$(basename "$0")] $*"
  if [[ "$level" == "ERROR" ]]; then echo "$line" >&2; else echo "$line"; fi
  echo "$line" >> "$LOG_FILE"
}
log_info()  { log INFO "$@"; }
log_warn()  { log WARN "$@"; }
log_error() { log ERROR "$@"; }

# Print an error and stop the script.
die() {
  log_error "$@"
  exit 1
}

require_command() {
  command -v "$1" > /dev/null 2>&1 || die "Required command '$1' is not installed."
}

# ---------- Version state files ----------
read_state() {
  local file="$STATE_DIR/$1"
  if [[ -f "$file" ]]; then cat "$file"; fi
}

write_state() {
  echo "$2" > "$STATE_DIR/$1"
}

# Prints the image tag of the existing container (empty if there is none).
running_tag() {
  local image
  image="$(docker inspect -f '{{.Config.Image}}' "$CONTAINER_NAME" 2> /dev/null || true)"
  echo "${image#"$IMAGE_NAME":}"
}

# ---------- Container management ----------
# start_container <tag> [extra docker run options...]
# Replaces the existing container with a new one running IMAGE_NAME:<tag>.
start_container() {
  local tag="$1"; shift
  local image="$IMAGE_NAME:$tag"

  docker image inspect "$image" > /dev/null 2>&1 || die "Image $image was not found on this server."
  [[ -f "$ENV_FILE" ]] || die "Environment file $ENV_FILE was not found. Create it first (see .env.example)."

  if docker ps -a --format '{{.Names}}' | grep -qx "$CONTAINER_NAME"; then
    log_info "Stopping and removing existing container '$CONTAINER_NAME'"
    docker stop "$CONTAINER_NAME" > /dev/null || log_warn "Container could not be stopped cleanly"
    docker rm -f "$CONTAINER_NAME" > /dev/null
  fi

  # APP_VERSION is set from the image tag so it always matches the deployed
  # version, even if app.env also contains an APP_VERSION line.
  local args=(run -d
    --name "$CONTAINER_NAME"
    --restart "$RESTART_POLICY"
    --env-file "$ENV_FILE"
    -e "APP_VERSION=$tag"
    -p "$HOST_PORT:$CONTAINER_PORT")

  # Show the server's hostname on the dashboard unless app.env sets a name.
  if ! grep -q '^INSTANCE_NAME=' "$ENV_FILE"; then
    args+=(-e "INSTANCE_NAME=$(hostname)")
  fi
  if [[ -n "$DOCKER_NETWORK" ]]; then
    args+=(--network "$DOCKER_NETWORK")
  fi
  args+=("$@" "$image")

  log_info "Starting container '$CONTAINER_NAME' from image $image (host port $HOST_PORT)"
  docker "${args[@]}" > /dev/null || die "docker run failed for image $image"
  log_info "Container started"
}

# Adds a version to the deployment history (one tag per line, oldest first).
record_history() {
  echo "$1" >> "$STATE_DIR/history"
}

# Removes images of versions deployed earlier by these scripts, keeping the
# KEEP_IMAGES most recently deployed versions plus the current and previous
# (rollback) versions. Images never deployed by these scripts are not touched.
# (Image creation dates are not used: Docker can give different builds the
# same date when only the version label changed.)
cleanup_old_images() {
  local history_file="$STATE_DIR/history" current previous recent tag
  [[ -f "$history_file" ]] || return 0

  current="$(read_state current_version)"
  previous="$(read_state previous_version)"
  # The last KEEP_IMAGES different versions, newest first.
  recent="$(tac "$history_file" | awk 'NF && !seen[$0]++' | head -n "$KEEP_IMAGES")"

  while read -r tag; do
    if [[ "$tag" == "$current" || "$tag" == "$previous" ]] || grep -qxF "$tag" <<< "$recent"; then
      continue
    fi
    if docker image inspect "$IMAGE_NAME:$tag" > /dev/null 2>&1; then
      log_info "Removing old image $IMAGE_NAME:$tag"
      docker rmi "$IMAGE_NAME:$tag" > /dev/null 2>&1 || log_warn "Could not remove $IMAGE_NAME:$tag"
    fi
  done < <(awk 'NF && !seen[$0]++' "$history_file")
}
