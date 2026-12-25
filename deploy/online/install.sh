#!/bin/sh
# Installs the online test environment on this machine. Can be run again safely.
set -eu
umask 077
cd "$(dirname "$0")"
here=$(pwd)
env=../.env

if [ ! -f "$env" ]; then
  # From the example, so that nothing is forgotten: every "dev-only" becomes random.
  while IFS= read -r line; do
    case $line in
      *=dev-only*) echo "${line%%=*}=$(openssl rand -hex 32)" ;;
      RABBITMQ_USER=*) echo "RABBITMQ_USER=kitchen" ;;
      \#*) ;;
      *) echo "$line" ;;
    esac
  done < ../.env.example > "$env.new"
  mv "$env.new" "$env"
  echo "Passwords written to deploy/.env. Keep a copy somewhere safe: the second factor of"
  echo "every account depends on TWO_FACTOR_SECRET."
fi

mkdir -p "$HOME/backups"
{
  crontab -l 2>/dev/null | grep -vF "$here/" || true
  echo "*/5 * * * * $here/update.sh >> $HOME/update.log 2>&1"
  echo "17 3 * * * $here/backup.sh >> $HOME/update.log 2>&1"
} | crontab -

./update.sh
