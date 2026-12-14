# Contributing to Quicksite

Quicksite serves one trusted workspace per installation. Keep publication fast, predictable and easy to undo. Please write UI copy, documentation and code comments in English.

## Before starting

For a change in behavior, open an issue describing the current result and the intended user outcome. Mention the relevant area, such as domains, publishing or MCP. Security reports belong in [private vulnerability reporting](https://github.com/hacimertgokhan/quicksite/security/advisories/new).

Work on a short-lived branch. Keep a pull request focused on one independently testable change. Include any documentation and migration steps needed by existing installations.

## Development

Use Rust stable with Cargo, Node.js 24 and npm, or use Docker Compose for the entire stack. The dashboard is built into static assets. Rust serves the dashboard, API and hosted sites on the same port, separated by hostname.

```sh
./setup.sh
set -a
. ./.env
set +a
(cd dashboard && npm ci && npm run build)
cargo run
```

Open http://localhost:8787. If Docker is already using that port, set `BIND=127.0.0.1:8788` for Cargo and export `PORT=8788` in the test shell. For dashboard changes, run `cd dashboard && npx vite build --watch` in another terminal and reload the Rust-served page. A local Cargo run stores data in quicksite.db. Compose has its own volume.

## Project map

| File | Responsibility |
| --- | --- |
| src/main.rs | HTTP dispatch, host separation, authentication and request limits |
| src/store.rs | Database schema, publication transactions, hostname and path checks |
| src/mcp.rs | Protocol negotiation, tool discovery and tool calls |
| src/auth.rs | Accounts, password hashing, sessions, roles and personal keys |
| src/dns.rs | Bounded wildcard and console address lookups |
| src/traffic.rs | Daily counters and retention |
| src/pack.rs | Local build directory packaging |
| dashboard/src | Ash dashboard, shadcn components and API client |
| tests/smoke.py | MCP client and HTTP integration checks |
| dashboard/tests/panel.mjs | Browser workflow, folder upload and narrow layout checks |

## Checks

```sh
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
(cd dashboard && npm run lint && npm run build)
```

With the service running locally, load the trusted local .env in your test shell. The following checks create temporary site names and clean them up on completion. Use an isolated local instance. The browser test needs Google Chrome and the dashboard dist folder. To use Playwright Chromium, run `npx playwright install chromium` inside dashboard and export `BROWSER_CHANNEL=chromium`.

```sh
set -a
. ./.env
set +a
uv run tests/smoke.py
(cd dashboard && node tests/panel.mjs)
```

Validate the optional edge without exposing any ports.

```sh
docker compose --profile https run --rm --no-deps edge caddy validate --config /etc/caddy/Caddyfile
```

## Account tests

The role suite creates accounts, changes permissions and disables a test user. Use a separate temporary database. The following sequence starts a disposable instance on port 18789 and closes it on exit. Run it from the repository root after building the dashboard.

```sh
(
  set -eu
  cargo build --locked
  scratch=$(mktemp -d)
  export PORT=18789 BIND=127.0.0.1:18789 DATABASE="$scratch/test.db"
  export QUICKSITE_TOKEN=$(openssl rand -hex 32)
  export MCP_TOKEN=$(openssl rand -hex 32)
  export ADMIN_HOST=localhost PRIMARY_DOMAIN=
  target/debug/quicksite &
  server=$!
  trap 'kill "$server" 2>/dev/null || true' EXIT
  curl -fsS --retry 6 --retry-all-errors http://localhost:18789/healthz
  QUICKSITE_TEST_INSTANCE=1 uv run tests/roles.py
)
```

## Review checklist

- Keep changes focused. Explain the user-facing behavior and how you tested it.
- Add regression coverage for changes to publication, rollback or authorization. Keep administrative operations out of the MCP tool list.
- Preserve host isolation and path validation. Never run submitted build commands in the publisher or expose a Docker socket.
- Keep user interfaces keyboard accessible. For visual changes, attach desktop and narrow viewport screenshots with private data removed.
- Include a migration and recovery steps for storage changes. Preserve existing releases when upgrading.
- Keep generated assets, API keys, database snapshots and .env files out of commits. Update the lockfiles when changing dependencies.
- If a security issue may expose credentials or customer data, report it privately to the operator or repository maintainer before opening a public issue.
