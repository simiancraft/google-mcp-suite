# Security policy

## Supported versions

Releases are published to npm as `google-mcp-suite` and as the container image `ghcr.io/simiancraft/google-mcp-suite`. Only the latest release line receives security fixes; fixes land on `main` and ship in the next release.

| Version | Supported |
|---------|-----------|
| latest 1.x | ✓ |
| older releases | ✗ |

## Reporting a vulnerability

Report security issues **privately** via GitHub Security Advisories: open [a new advisory](https://github.com/simiancraft/google-mcp-suite/security/advisories/new) on this repository. If that route is not available to you, email **info@simiancraft.com**.

Please do **not** open a public GitHub issue for security reports.

You should receive an acknowledgement within **3 business days**. We aim to ship a patch (or publish a mitigation plan) within **14 days** of a confirmed report.

## Scope

Unlike a pure-function library, these servers hold real credential, filesystem, and network surface: they authenticate to Google as a user, store OAuth tokens on disk, and act on a user's mail, files, and calendar across multiple accounts. Realistic in-scope issues:

- **Credential storage.** OAuth tokens or the shared client secret written with overly permissive file modes, to an unexpected location, or into a path an attacker can read.
- **Credential leakage in logs.** Access tokens, refresh tokens, authorization codes, or message contents emitted to stdout/stderr, error messages, or tool responses.
- **Scope over-grant.** A service requesting or using broader OAuth scopes than its operations require, widening blast radius if a token leaks.
- **Account confusion.** A path by which an operation runs against a different account than the one the running instance was configured for (`GOOGLE_MCP_ACCOUNT`), causing cross-account reads or writes.
- **Path traversal / unsafe file writes.** Download, attachment, or export operations that write outside an intended directory based on attacker-influenced filenames.
- **Credential paths.** A Gmail or Drive operation that reads or writes a local path inside the config directory, the client secret, or a `GOOGLE_MCP_TOKEN` file, or outside `GOOGLE_MCP_FILES_DIR` when it is set ([File paths](./src/auth/README.md#file-paths)).
- **The host's setup page.** A way past its login code, session, CSRF token, or `Host` and `Origin` checks; a response that shows the client secret, a token, or a login code; or a consent saved for a Google account other than the one a label is pinned to ([Browser setup](./src/host/README.md#browser-setup)).
- **The container image.** The published image running as root, writing outside `/data` and `/tmp`, carrying a credential in a layer, or failing `gh attestation verify`.
- **SSRF / request forgery.** Any path where untrusted input controls an outbound request target beyond the intended Google API surface.
- **Supply chain.** Compromised dev dependency, tampered build artifact, or typosquatting of a package or server name.

### Out of scope

- **Incorrect API results or missing operations.** These are bugs; file a regular [GitHub issue](https://github.com/simiancraft/google-mcp-suite/issues).
- **Vulnerabilities in Google's APIs or the `@googleapis/*` / `google-auth-library` packages.** Report upstream; we will track and bump.
- **Misconfiguration of your own Google Cloud OAuth app, scopes, or credentials** outside what this repo's code controls.
