# Security policy

## Report a concern

[Report a vulnerability privately](https://github.com/hacimertgokhan/quicksite/security/advisories/new). Include the affected commit, observed impact and the minimum information needed to reproduce the issue in a disposable environment. Redact tokens, site contents and personal data. Do not put credentials in an issue, log or screenshot. Security fixes target the main branch.

## Trust boundary

One instance is one trusted workspace. Use separate installations for mutually untrusted publishers. A publisher can serve arbitrary HTML and JavaScript to visitors. Do not place sensitive services on shared parent-domain cookies. Use a dedicated publication domain. Keep the admin hostname separate and never upload user content to the admin origin.

| Credential | Scope |
| --- | --- |
| QUICKSITE_TOKEN | Administrative JSON API, including domain and site deletion |
| MCP_TOKEN | Discovery, publication, release history and rollback across all configured domains |
| Personal MCP key | Publication and rollback restricted to the issuing account’s site scope |
| Browser session | Account permissions until sign-out, revocation or expiry |

The two environment keys must differ. An empty MCP_TOKEN disables the global agent credential. Personal keys remain independent. Use the least privileged personal key available. Keep recovery credentials out of client configurations.

## Authentication and revocation

- The setup script generates random environment keys. Supply bearer keys only over HTTPS or loopback. Owner setup exchanges the recovery key for a browser session.
- Passwords use Argon2id with per-password salts. Five failed password attempts lock an existing account for one minute. Keep additional request limits at the network edge.
- The server stores hashes of random session tokens and personal keys. Browser cookies are HttpOnly, SameSite Strict and host-scoped. HTTPS deployments use Secure cookies with a __Host- prefix. Sessions expire after 12 hours. At most eight sessions are retained per user in normal sequential use.
- Invitation links carry a single-use secret in the URL fragment. Send them privately. A link expires after 24 hours. An owner can invalidate an outstanding link by choosing **Reset access** or **Disable**.
- Role changes, disabling a user and resetting access invalidate personal credentials. Resetting access also removes the previous password and re-enables the account. Sites remain online after their publisher loses access.
- For suspected disclosure, revoke the affected personal key or reset the member. For an exposed environment credential, rotate it in .env and recreate the container. Rotation alone does not revoke previously issued sessions. Reset affected account passwords, review the team and restore trusted releases where appropriate.

## Owner recovery

If you have lost the owner password, the setup token remains an administrative credential. On the trusted host, load .env, then use the administrative change-password endpoint with a new password read from a protected JSON file. Do not put passwords in shell history. The file must contain a single password field. Protect it with owner-only permissions and remove it from storage once recovery is complete.

```sh
set -a
. ./.env
set +a
curl --fail-with-body -sS "http://127.0.0.1:$PORT/api/change_password" \
  -H "Host: $ADMIN_HOST" -H "Authorization: Bearer $QUICKSITE_TOKEN" \
  -H 'Content-Type: application/json' --data-binary @/path/to/private-file.json
```

## Deployment checklist

- Keep .env readable only by the service operator. Treat Docker access and backups as privileged. Do not mount the Docker socket.
- Set ADMIN_HOST to a hostname you control. Use TLS and preserve the original Host header at the edge. The included HTTPS profile sets HSTS for each host. Do not expose port 8787 directly to the internet.
- Configure per-client rate limits at the internet-facing proxy, especially for the console and MCP. Do not trust client-supplied forwarding headers for identity. Quicksite limits concurrency and upload time, but does not implement distributed abuse protection.
- The service accepts at most 12 simultaneous backend operations, of which at most two can use the large POST endpoints. The body deadline is 60 seconds. Control operations accept up to 64 KiB and MCP and publishing accept up to 48 MiB of JSON.
- The workspace permits 1,000 sites and 1 GiB of retained file content. SQLite indexes, metadata, transactions, logs and backups consume additional disk. Set host resource limits and monitor free space.
- The dashboard restricts script sources to the current origin and blocks framing. Published sites are deliberately separate browser origins with their own content policies. Never rely on the dashboard policy to sanitize a published site.
- Review Dependabot alerts, dependency changes and pinned container digests. Run cargo audit and npm audit before releases. Restore-test backups before production use.

See [OWASP HTTP headers](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html) and [GitHub Actions hardening](https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions) for deployment guidance.
