#!/bin/sh
# Copies both databases to ~/backups. Run by cron every night.
set -eu
umask 077
cd "$(dirname "$0")/.."
VERSION=$(cat "$HOME/.kitchen/current")
export VERSION
for database in identity catalog; do
  file=$HOME/backups/$database-$(date -u +%F).dump
  docker compose -f compose.yaml -f online/compose.yaml exec -T postgres \
    pg_dump -U postgres --format=custom "$database" > "$file.new"
  mv "$file.new" "$file"
done
find "$HOME/backups" -name '*.dump*' -mtime +7 -delete
echo "$(date -u +%FT%TZ) databases copied"
