#!/usr/bin/env bash
set -euo pipefail

readonly deployment_dir=/opt/banglacraft-members
readonly registry=ghcr.io
readonly repository=ghcr.io/techfriendsbd/banglacraft-members
readonly command=${SSH_ORIGINAL_COMMAND-}

cd "$deployment_dir"

if [[ $command == status ]]; then
  printf 'Banglacraft deployment host is ready.\n'
  if [[ -s current-image ]]; then
    printf 'Current image: %s\n' "$(<current-image)"
  fi
  exit 0
fi

if [[ ! $command =~ ^deploy\ (sha256:[0-9a-f]{64})\ ([a-zA-Z0-9-]{1,39})$ ]]; then
  printf 'Expected a deploy command with a SHA-256 image digest and registry username.\n' >&2
  exit 2
fi

readonly next_image="$repository@${BASH_REMATCH[1]}"
readonly registry_user=${BASH_REMATCH[2]}
read -r registry_token
[[ -n $registry_token ]]

umask 077
exec 9>.release.lock
flock 9
export DOCKER_CONFIG
DOCKER_CONFIG=$(mktemp -d)
cleanup() {
  if [[ -f $DOCKER_CONFIG/config.json ]]; then
    unlink "$DOCKER_CONFIG/config.json"
  fi
  rmdir "$DOCKER_CONFIG"
}
trap cleanup EXIT
printf '%s\n' "$registry_token" |
  docker login "$registry" --username "$registry_user" --password-stdin
unset registry_token

export APP_IMAGE="$next_image"
docker compose pull app
if ! docker compose up --detach --no-build --wait --wait-timeout 120; then
  if [[ -s current-image ]]; then
    export APP_IMAGE
    APP_IMAGE=$(<current-image)
    printf 'Restoring previous application image.\n' >&2
    docker compose up --detach --no-build --wait --wait-timeout 120
  fi
  exit 1
fi

printf '%s\n' "$next_image" >current-image.new
mv -f current-image.new current-image
