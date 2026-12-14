# Quicksite

Publish a site on a subdomain in one MCP call. Quicksite is a self-hosted Rust service with a dark shadcn/ui dashboard. One installation can serve multiple root domains, each with its own subdomains.

Use it for app privacy notices, support pages, documentation or small static frontends. An agent can send a single HTML document directly. For a larger site, build locally or in CI and upload the output directory.

![Quicksite dashboard](docs/dashboard.jpg)

## Run locally

Install Docker with Compose v2 or newer, a POSIX shell and OpenSSL. From this directory run

```sh
./setup.sh
docker compose up -d --build
curl http://localhost:8787/healthz
```

Open [the dashboard](http://localhost:8787) and sign in with the value of `QUICKSITE_TOKEN` in the newly created `.env`. The setup script keeps an existing file unchanged. The browser stores the admin token in session storage for the current tab. Sign out on shared machines.

Choose **New site**, enter `hello`, leave the domain as `localhost`, paste `<h1>Hello</h1>` and publish. Visit [hello.localhost](http://hello.localhost:8787). If your resolver does not recognize wildcard localhost, verify routing with

```sh
curl -H 'Host: hello.localhost' http://localhost:8787/
```

To publish a privacy page, select **Privacy policy** and supply the app name and your approved policy text. Quicksite formats and escapes the text. It does not infer data practices or generate legal statements.

## Publish from an AI client

Use the **MCP** tab to copy the configuration. Clients that accept an HTTP server entry can use the following example. Replace the placeholder privately with the value of `MCP_TOKEN`. Use the client's secret store when available. A client running on another machine needs a reachable HTTPS endpoint.

```json
{
  "mcpServers": {
    "quicksite": {
      "type": "http",
      "url": "http://localhost:8787/mcp",
      "headers": { "Authorization": "Bearer <MCP_TOKEN>" }
    }
  }
}
```

Try this prompt in your client

> List my Quicksite domains. Create a one-page support site for my app at help.localhost. Ask for the app name and support address, then publish the HTML with publish_site and return the URL.

The [Streamable HTTP](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports) endpoint accepts authenticated JSON-RPC POST requests. It uses stateless JSON responses and protocol revision 2025-06-18. It does not open a server event stream.

| Tool | What it does |
| --- | --- |
| `list_domains` | Find configured root domains |
| `list_sites` | Read active hostnames and version IDs |
| `publish_site` | Create a site or replace its entire contents |
| `history` | List retained versions for a full `host` |
| `activate` | Restore a retained `version` for a full `host` |

The smallest useful `publish_site` arguments are

```json
{"domain":"localhost","subdomain":"help","html":"<h1>Support</h1>"}
```

For multiple files, send a map of relative paths to UTF-8 strings or base64 objects.

```json
{
  "domain": "localhost",
  "subdomain": "docs",
  "framework": "Astro",
  "files": {
    "index.html": "<a href='/about/'>About</a>",
    "about/index.html": "<h1>About this app</h1>",
    "note.txt": { "base64": "SGVsbG8=" }
  }
}
```

Omit `version` to create a hostname. To replace it, first read the current version with `list_sites` and include that integer in the next publication. A stale version fails without changing the live files. Each publication is one database transaction. The last five releases are kept per hostname. The dashboard's version button opens release history. Deleting a site permanently removes its releases.

For a runnable example using the Python MCP SDK, install [uv](https://docs.astral.sh/uv/) and choose an unused `hello` hostname.

```sh
set -a
. ./.env
set +a
uv run examples/publish.py
```

## Frameworks

Select **Build folder** and upload the directory containing `index.html`. Framework selection labels the release. You control the build, including framework versions and environment variables.

| Project | What to upload |
| --- | --- |
| HTML | A page or directory with index.html |
| [Next.js](https://nextjs.org/docs/app/guides/static-exports) | Set `output: "export"` in the Next config, run `npm run build`, upload `out/` |
| Astro | Run a static build and upload `dist/` |
| React, Vue or Vite | Upload the generated `dist/` or equivalent folder. Enable SPA routing for client-side routers |

Quicksite serves static output. Build steps, Node servers, server components requiring a live runtime, API routes and SSR are outside this release. No submitted source code runs on the host. Client-side JavaScript runs in visitors' browsers.

Routes try an exact file, a clean HTML path and a directory index. SPA fallback serves index.html for unmatched paths without a file extension. A supplied 404.html is returned with HTTP 404. Each release supports up to 2,000 files, 32 MiB decoded and 48 MiB of JSON. Hidden paths other than .well-known are rejected. Never upload secrets, project roots or source maps containing private code.

### Publish a build without sending its contents through the model

The Rust CLI emits a request body on standard output. Use the prebuilt container or run `cargo run -- pack ...`. This example assumes a trusted local .env and a build in ./dist. Include the current version as the final argument when replacing a release.

```sh
set -a
. ./.env
set +a
docker compose run --rm -T --no-deps -v "$PWD/dist:/build:ro" quicksite \
  pack /build localhost docs Vite --spa |
  curl --fail-with-body -sS "http://localhost:$PORT/api/publish_site" \
    -H "Authorization: Bearer $QUICKSITE_TOKEN" \
    -H 'Content-Type: application/json' --data-binary @-
```

The admin JSON API accepts the same argument objects via POST /api/TOOL. Additional admin operations are `add_domain` and `remove_domain` with a `domain`, plus `delete_site` with a full `host` and current `version`. The MCP-only token cannot access the admin API.

## Connect public domains

1. On a server with a public IP, run ./setup.sh. Set `ADMIN_HOST=console.example.com` in .env. Use the exact lowercase hostname without a scheme, path or port.
2. Point the console hostname and `*.example.com` at the server with DNS A records. Use AAAA only where IPv6 is reachable. Allow inbound TCP 80 and 443. UDP 443 is optional for HTTP/3.
3. Run `docker compose --profile https up -d --build`. Open the console over HTTPS. Keep the local backend port bound to loopback.
4. In **Domains**, add `example.com`. Publish to `privacy` and open https://privacy.example.com. Add more root domains the same way with a wildcard record for each. Quicksite records domain configuration. It does not change DNS or verify ownership.
5. Update your MCP client to use https://console.example.com/mcp.

The included [Caddy configuration](https://caddyserver.com/docs/automatic-https) requests certificates on demand. The permission endpoint permits the admin hostname and published hostnames. Root domain redirects, wildcard certificates and DNS provisioning are outside the service. Certificate issuance needs working public DNS and a reachable server. If you run another reverse proxy, forward the original Host header, terminate TLS and omit the https profile.

## Operations

- Treat the installation as one trusted workspace. The agent key can read names, replace any site and roll back releases. Keep it out of site files and prompts. Rotate tokens by editing .env and recreating the service. Keep untrusted apps on separate installations and avoid parent-domain authentication cookies.
- SQLite and uploaded bytes live in the Compose data volume. Caddy certificates use a separate volume. Stop the service before taking a filesystem snapshot or use SQLite's online backup mechanism. Back up .env separately. Keep one writer instance per database.
- `docker compose logs quicksite` shows service startup. `docker compose down` retains named volumes. Adding `-v` destroys the data. Use the same profile on shutdown if Caddy is enabled.
- The production console and each published site have distinct hostnames. Only GET and HEAD are served on site hosts. Use `localhost` for local administration, not the numeric IP address.

See [CONTRIBUTING.md](CONTRIBUTING.md) for development, validation and review guidelines.

See [SECURITY.md](SECURITY.md) for key rotation, deployment limits and private reporting. Use separate tokens for the admin API and MCP. The service rejects identical keys.
