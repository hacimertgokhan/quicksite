<p align="center"><img src="docs/cover.svg" width="100%" alt="Quicksite — publish a site with one MCP call"></p>

<p align="center">
  <a href="https://github.com/hacimertgokhan/quicksite/actions/workflows/checks.yml"><img src="https://github.com/hacimertgokhan/quicksite/actions/workflows/checks.yml/badge.svg?branch=main" alt="Quicksite checks"></a>
  <img src="https://img.shields.io/badge/Rust-Axum-252525?logo=rust" alt="Rust and Axum">
  <img src="https://img.shields.io/badge/Docker-Compose-252525?logo=docker&logoColor=white" alt="Docker Compose">
  <img src="https://img.shields.io/badge/MCP-Streamable_HTTP-252525" alt="MCP Streamable HTTP">
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#public-domains">Public domains</a> ·
  <a href="docs/publishing.md">MCP &amp; API</a> ·
  <a href="docs/operations.md">Operations</a> ·
  <a href="SECURITY.md">Security</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

# Quicksite

Give an AI assistant a subdomain and the text of your app’s privacy notice. It can publish the page, return the URL and update it later without creating a repository or spinning up another container.

Quicksite hosts static sites on infrastructure you control. One Rust service handles the dashboard, the MCP endpoint and routing. SQLite stores releases, accounts and daily traffic counters. Configure wildcard DNS once for each root domain.

![Quicksite dashboard with three example sites](docs/dashboard.jpg)

## Quick start

Install Docker with Compose, Git and OpenSSL. Use a POSIX shell on Linux, macOS or WSL.

```sh
git clone https://github.com/hacimertgokhan/quicksite.git
cd quicksite
./install.sh
```

1. Open [localhost:8787](http://localhost:8787) and choose **First time? Use setup token**.
2. Read `QUICKSITE_TOKEN` from the private `.env` file. Paste it into the sign-in form.
3. Open **Account**, set a password, then sign in as `owner`. Keep the setup token private for recovery.
4. Choose **New site**, enter `hello`, select `localhost` and paste `<h1>Hello, web.</h1>`.
5. Click **Publish** and open [hello.localhost:8787](http://hello.localhost:8787).

The local installation listens on loopback. A custom domain entered locally gets a preview such as `privacy.example.com.localhost:8787`. Publishing to the internet requires a public server and DNS.

## Public domains

On a fresh server, replace `example.com` with a domain you own. Open TCP ports 80 and 443. At your DNS provider, add these two records.

| Type | Name | Value |
| --- | --- | --- |
| A | `console` | Your server’s public IPv4 address |
| CNAME | `*` | `console.example.com` |

Then run the installer from the repository directory.

```sh
./install.sh example.com
```

The installer configures `console.example.com`, registers the first root in Quicksite and starts Caddy for HTTPS. Sign in at the console using the setup token. Choose **Domains → Check DNS** to compare a random subdomain with your console address.

**Does every site need a DNS record?** A working wildcard covers new names automatically. Once you publish `privacy`, Quicksite routes `privacy.example.com` immediately. Existing explicit DNS records take precedence. The first HTTPS request can take longer while Caddy obtains a certificate.

To add another domain, choose **Connect domain**, create its wildcard at your DNS provider and check it in Quicksite. Select the pencil beside a site in **Sites** or choose **Edit address** in **Domains**. Change the subdomain or select another connected domain, review the new address and choose **Save address**. Releases and traffic history follow the site. The old address stops serving the site. DNS checks are advisory. Quicksite never edits a registrar account.

<details>
<summary>Domain management preview</summary>

![Domain routing with example configuration](docs/domains.jpg)

</details>

## Publish with an AI assistant

Open **MCP → Generate key**, copy the personal key once and configure your client with the console’s `/mcp` URL and a bearer authorization header. The MCP panel includes a copyable configuration. Keep the key in the client’s secret store.

> Publish my approved privacy notice at privacy.example.com. Use the Quicksite tools to check the domain and existing site first. Keep the wording unchanged and return the URL.

For a single page the assistant calls `publish_site` with a small JSON object.

```json
{
  "domain": "example.com",
  "subdomain": "support",
  "html": "<h1>Support</h1><a href='mailto:help@example.com'>Contact us</a>"
}
```

Each publish replaces the complete site in one transaction. You must supply the current version to update a live site. Open the version button beside a site to restore any of its last five releases.

[Read the MCP tool reference, multi-file examples and CLI guide →](docs/publishing.md)

## Bring an existing app

| Starting point | What to publish |
| --- | --- |
| App privacy notice | Choose **Privacy policy**, supply your app name and approved policy text |
| HTML | Paste a complete document or upload a folder with index.html |
| Next.js | Configure [static exports](https://nextjs.org/docs/app/guides/static-exports), build and upload **out/** |
| Astro | Build in static mode and upload **dist/** |
| React, Vue or Vite | Upload the compiled directory and enable SPA fallback for a client-side router |

Build your project locally or in CI. Quicksite serves static output. It does not execute build scripts, Next.js server routes, SSR or backend application code. Each release allows 2,000 files and 32 MiB of decoded content.

## Team access

The owner creates a username and a one-time invite under **Team**. Send both privately. An invitation expires in 24 hours. Each member sets their own password.

| Capability | Owner | Publisher | Viewer |
| --- | --- | --- | --- |
| Read site history and traffic | All sites | Own sites | All sites |
| Create, replace, move, restore and delete | All sites | Own sites | No |
| Generate personal MCP keys | Yes | Yes | No |
| Connect or remove root domains | Yes | No | No |
| Invite, reset, disable or change roles | Yes | No | No |

All members can see configured root domains. A Publisher can claim unused subdomains on any of them. Use separate workspaces for unrelated customers. Changing a role revokes active sessions and the member’s personal MCP key.

<details>
<summary>Team controls and invitations</summary>

![Example users and permissions](docs/team.jpg)

</details>

## Traffic

Inspect daily page views, requests, response bytes and 404s across the workspace or for one site. Choose seven or thirty days. The dashboard refreshes every ten seconds while visible.

Counters use UTC. Views include successful HTML GET requests, including bots and reloads. They do not measure unique visitors. Quicksite stores daily totals without client IPs, request paths, cookies or referrers in the analytics table.

![Example traffic over seven days](docs/traffic.jpg)

*Screenshots use illustrative accounts, domains and traffic.*

## Run and maintain

- [Installation settings, DNS troubleshooting and backups](docs/operations.md)
- [Security policy, credentials and deployment limits](SECURITY.md)
- [Local development, tests and pull requests](CONTRIBUTING.md)
- [Report a non-sensitive issue](https://github.com/hacimertgokhan/quicksite/issues)
