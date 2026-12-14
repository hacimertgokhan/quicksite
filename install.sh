#!/bin/sh
set -eu
cd "$(dirname "$0")"
command -v docker >/dev/null || { echo 'Install Docker with Compose first.' >&2; exit 1; }
docker compose version >/dev/null
docker info >/dev/null
if [ "$#" -gt 1 ]; then echo 'Usage: ./install.sh [example.com]' >&2; exit 1; fi
domain=${1:-}
if [ -n "$domain" ]; then
  if ! printf '%s' "$domain" | awk -F. 'NF < 2 || length > 220 || $NF !~ /[a-z]/ {exit 1} {for(i=1;i<=NF;i++)if($i!~/^[a-z0-9-]+$/||$i~/^-|-$/||length($i)>63) exit 1} END{if(NR!=1)exit 1}'; then
    echo 'Enter a lowercase domain such as example.com.' >&2; exit 1
  fi
  if [ -f .env ] && ! grep -Fxq "ADMIN_HOST=console.$domain" .env; then
    echo 'Existing .env preserved. Set ADMIN_HOST and PRIMARY_DOMAIN explicitly to change servers.' >&2; exit 1
  fi
fi
if [ ! -e .env ]; then
  PRIMARY_DOMAIN="$domain" ./setup.sh
fi
host=$(sed -n 's/^ADMIN_HOST=//p' .env)
port=$(sed -n 's/^PORT=//p' .env)
if [ "$host" = localhost ]; then
  docker compose up -d --build
  echo "Open http://localhost:${port:-8787}"
else
  docker compose --profile https up -d --build
  echo "Point $host to your server, then open https://$host"
  if [ -n "$domain" ]; then echo "Add wildcard CNAME *.$domain to $host for automatic subdomains."; fi
fi
echo 'Use QUICKSITE_TOKEN in .env to sign in. Keep both tokens private.'
