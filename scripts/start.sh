#!/bin/sh
set -e

# Fly mounts the volume as root, so fix ownership and drop to the node user
if [ "$(id -u)" = 0 ]; then
  chown node:node /data
  exec setpriv --reuid=node --regid=node --init-groups "$0" "$@"
fi

if [ -z "$LITESTREAM_BUCKET" ]; then
  exec node build
fi

litestream restore -if-replica-exists -if-db-not-exists /data/where.db
exec litestream replicate -exec "node build"
