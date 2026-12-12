#!/bin/sh
set -e

# Le dossier ./data vient de l'hôte : on remet les droits au compte node,
# puis on abandonne les privilèges root pour lancer RetroTV.
if [ "$(id -u)" = "0" ]; then
  # Alpine n'a pas de fuseau par défaut avec tzdata : on relie TZ à localtime.
  if [ -n "$TZ" ] && [ -f "/usr/share/zoneinfo/$TZ" ]; then
    ln -snf "/usr/share/zoneinfo/$TZ" /etc/localtime
    echo "$TZ" > /etc/timezone
  fi
  mkdir -p /data
  chown -R node:node /data 2>/dev/null || true
  exec su-exec node "$@"
fi

exec "$@"
