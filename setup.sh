#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
set -C
if [ ! -e .env ]; then
  host=localhost
  root=${PRIMARY_DOMAIN:-}
  if [ -n "$root" ]; then
    case "$root" in *[!a-z0-9.-]*) echo 'Invalid root domain' >&2; exit 1;; esac
    host="console.$root"
  fi
  admin=$(openssl rand -hex 32)
  agent=$(openssl rand -hex 32)
  printf 'ADMIN_HOST=%s\nPRIMARY_DOMAIN=%s\nPORT=8787\nQUICKSITE_TOKEN=%s\nMCP_TOKEN=%s\n' "$host" "$root" "$admin" "$agent" > .env
  echo 'Created .env with separate dashboard and MCP credentials.'
else
  echo 'Keeping existing .env.'
fi
