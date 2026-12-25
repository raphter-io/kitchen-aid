#!/bin/sh
# Installs the last commit of `dev` once its images are published. Run by cron.
set -eu
# Read as a whole before running: the checkout below replaces this very file.
main() {
  cd "$(dirname "$0")/../.."
  state=$HOME/.kitchen
  mkdir -p "$state"
  exec 9> "$state/lock"
  flock -n 9 || exit 0

  git fetch --quiet origin dev
  wanted=$(git rev-parse origin/dev)
  current=$(cat "$state/current" 2>/dev/null || true)
  if [ "$wanted" = "$current" ] || [ "$wanted" = "$(cat "$state/refused" 2>/dev/null)" ]; then
    exit 0
  fi
  # Not published yet, or its checks failed: this version waits.
  for service in identity catalog web; do
    docker pull --quiet "$IMAGE:$service-$wanted" > "$state/pull" 2>&1 || {
      [ -n "$current" ] || cat "$state/pull"
      exit 0
    }
  done

  if start "$wanted"; then
    echo "$wanted" > "$state/current"
    log "installed $wanted"
    clean "$wanted" "$current"
    return
  fi
  log "FAILED to start $wanted"
  compose logs --no-color --tail 50 || true
  echo "$wanted" > "$state/refused"
  if [ -n "$current" ]; then
    start "$current" && log "back to $current"
  fi
  return 1
}

IMAGE=ghcr.io/raphter-io/kitchen-app

log() { echo "$(date -u +%FT%TZ) $1"; }

compose() {
  docker compose --progress quiet -f deploy/compose.yaml -f deploy/online/compose.yaml "$@"
}

start() { # start <commit>
  git checkout --quiet --detach "$1" || return 1
  export VERSION="$1"
  compose up --detach --no-build --remove-orphans --wait --wait-timeout "${START_TIMEOUT:-180}"
}

# Only our own images: the machine may run other things.
clean() { # clean <commit to keep> <commit to keep>
  docker images --format '{{.Repository}}:{{.Tag}}' "$IMAGE" |
    grep -vF -e "$1" -e "${2:-$1}" | xargs -r docker rmi > /dev/null || true
}

main
exit
