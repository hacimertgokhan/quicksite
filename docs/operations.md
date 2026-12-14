# Operations and recovery

## Installation settings

| Variable | Default | Purpose |
| --- | --- | --- |
| `ADMIN_HOST` | localhost | Exact console hostname. No scheme, port or path |
| `PRIMARY_DOMAIN` | empty | Root domain to seed once on first configuration |
| `PORT` | 8787 | Local Docker port bound to loopback |
| `QUICKSITE_TOKEN` | generated | Owner setup and recovery credential |
| `MCP_TOKEN` | generated | Optional workspace-wide agent key |
| `BIND` | 127.0.0.1:8787 | Direct Rust listener. Compose sets the container listener |
| `DATABASE` | quicksite.db | SQLite path. Docker uses /data/quicksite.db |

The installer preserves existing credentials. To promote a development installation, edit ADMIN_HOST and PRIMARY_DOMAIN in .env explicitly. Set up public DNS and run ./install.sh again. Move any sites still under localhost with **Domains → Edit address**. Sites moved to a new address stop responding at their previous address.

## DNS and HTTPS

The included [Caddy edge](https://caddyserver.com/docs/automatic-https) terminates TLS. Its on-demand permission check allows the console and existing published hosts. It does not request a wildcard certificate. Each new hostname can incur certificate issuance time on first visit. Plan for certificate authority limits.

Keep TCP 80 and 443 open. UDP 443 is optional. If you manage your own TLS proxy, run `docker compose up -d --build` without the https profile. Forward the original Host header and serve the public console via HTTPS. The application expects the console Origin to match its hostname.

| Symptom | Check |
| --- | --- |
| Local 404 | Open localhost instead of 127.0.0.1. The Host header selects the site. |
| Wildcard pending | Check the authoritative DNS zone, record name, TTL and any conflicting exact record. |
| Wildcard differs | Compare both IPv4 and IPv6. A CDN or load balancer may intentionally return different answers. |
| HTTPS error | Confirm public routing and inspect `docker compose --profile https logs edge`. DNS success alone does not prove TLS. |
| Console login rejected | Verify HTTPS and the original Host header. Try the owner setup token or wait 60 seconds after five failed passwords. |
| Upload rejected | Select a static output folder with index.html. Check hidden files and request limits. |
| Conflict on publish | Re-read the active version before submitting a replacement. |

## Backup and restore

Using the same Compose project and directory, stop writes and export a snapshot. Protect this file like a credential. It contains hosted content and the account store.

```sh
umask 077
docker compose stop quicksite
docker compose run --rm --no-deps -T --entrypoint tar quicksite -C /data -cf - . > quicksite-backup.tar
docker compose start quicksite
tar -tf quicksite-backup.tar
```

Keep a separate encrypted backup of .env. Test recovery into a **fresh empty volume** on a separate machine or Compose project before using it in production.

```sh
docker compose run --rm --no-deps -T --entrypoint tar quicksite -C /data -xf - < quicksite-backup.tar
./install.sh
```

For upgrades, take a backup first, pull the intended commit and rerun the installer. Existing sites are assigned to the owner when upgrading from the token-only release.

## Operations

- Treat the installation as one trusted workspace. The global agent key can read names, replace any site and roll back releases. Keep it out of site files and prompts. Rotate tokens by editing .env and recreating the service. Keep untrusted apps on separate installations and avoid parent-domain authentication cookies.
- SQLite and uploaded bytes live in the Compose data volume. Caddy certificates use a separate volume. Stop the service before taking a filesystem snapshot or use SQLite's online backup mechanism. Back up .env separately. Keep one writer instance per database.
- `docker compose logs quicksite` shows service startup. `docker compose down` retains named volumes. Adding `-v` destroys the data. Use the same profile on shutdown if Caddy is enabled.
- The production console and each published site have distinct hostnames. Only GET and HEAD are served on site hosts. Use `localhost` for local administration, not the numeric IP address.

[Back to Quicksite](../README.md)
