# Publishing with Quicksite

Choose **MCP → Generate key**. Save the one-time value privately, then copy the configuration. Clients that accept an HTTP server entry can use the following example. Replace the placeholder privately with your personal key. Use the client's secret store when available. A client running on another machine needs a reachable HTTPS endpoint.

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

For a runnable example using the Python MCP SDK, install [uv](https://docs.astral.sh/uv/) and choose an unused `hello` hostname. This operator example loads the workspace MCP key. A personal key can be supplied as MCP_TOKEN instead.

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

## Operational endpoints

The dashboard uses authenticated JSON POST requests. Headless administrators can supply the admin bearer key. Never give that credential to a browser extension or agent.

| Endpoint | Payload | Effect |
| --- | --- | --- |
| `/api/check_dns` | `{"domain":"example.com"}` | Compare a fresh wildcard lookup to the console addresses |
| `/api/move_site` | `{"host":"old.example.com","domain":"example.com","subdomain":"new","version":7}` | Move releases and daily counters to the new host |
| `/api/traffic` | `{}` or `{"host":"new.example.com"}` | Read daily counters within the caller's scope |
| `/api/me` | `{}` | Read the current account and role |

Versions are unique within the workspace. Never hard-code the version shown in examples. Query `list_sites` first.

[Back to Quicksite](../README.md)
