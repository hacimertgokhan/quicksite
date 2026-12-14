#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
set -C
if [ ! -e .env ]; then
  admin=$(openssl rand -hex 32)
  agent=$(openssl rand -hex 32)
  printf 'ADMIN_HOST=localhost\nPORT=8787\nQUICKSITE_TOKEN=%s\nMCP_TOKEN=%s\n' "$admin" "$agent" > .env
  echo 'Created .env with separate dashboard and MCP credentials.'
else
  echo 'Keeping existing .env.'
fi
