# Security policy

## Report a concern

Contact the repository owner privately. Include the affected commit, observed impact and the minimum information needed to reproduce the issue in a disposable environment. Redact tokens, site contents and personal data. Do not put credentials in an issue, log or screenshot. Security fixes target the main branch.

## Trust boundary

One instance is one trusted workspace. Use separate installations for mutually untrusted publishers. A publisher can serve arbitrary HTML and JavaScript to visitors. Do not place sensitive services on shared parent-domain cookies. Use a dedicated publication domain. Keep the admin hostname separate and never upload user content to the admin origin.

| Credential | Scope |
| --- | --- |
| QUICKSITE_TOKEN | Administrative JSON API, including domain and site deletion |
| MCP_TOKEN | Discovery, publication, release history and rollback across all configured domains |

The credentials must differ. Leaving MCP_TOKEN empty disables authenticated MCP access. Generate random values using setup.sh. Supply credentials only in Authorization headers over HTTPS or loopback. Never put a token in a URL. Signing out clears the tab's admin credential. If either token is exposed, replace it in the server's .env with a new random value and recreate the container. Review all active releases and restore a known good version from an independent backup when needed.

## Deployment checklist

- Keep .env readable only by the service operator. Treat Docker access and backups as privileged. Do not mount the Docker socket.
- Set ADMIN_HOST to a hostname you control. Use TLS and preserve the original Host header at the edge. The included HTTPS profile sets HSTS for each host. Do not expose port 8787 directly to the internet.
- Configure per-client rate limits at the internet-facing proxy, especially for the console and MCP. Do not trust client-supplied forwarding headers for identity. Quicksite limits concurrency and upload time, but does not implement distributed abuse protection.
- The service accepts at most 12 simultaneous backend operations, of which at most two can use the large POST endpoints. The body deadline is 60 seconds. Control operations accept up to 64 KiB and MCP and publishing accept up to 48 MiB of JSON.
- The workspace permits 1,000 sites and 1 GiB of retained file content. SQLite indexes, metadata, transactions, logs and backups consume additional disk. Set host resource limits and monitor free space.
- The dashboard restricts script sources to the current origin and blocks framing. Published sites are deliberately separate browser origins with their own content policies. Never rely on the dashboard policy to sanitize a published site.
- Review Dependabot alerts, dependency changes and pinned container digests. Run cargo audit and npm audit before releases. Restore-test backups before production use.

See [OWASP HTTP headers](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html) and [GitHub Actions hardening](https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions) for deployment guidance.
