**English** · [Português](SECURITY.pt-BR.md)

# Security policy

VVPost handles API credentials, so we take vulnerabilities seriously. Thank you for reporting
responsibly.

## How to report

**Don't open a public issue.** Use GitHub's private reporting: on this repository's **Security**
tab, click **Report a vulnerability**. Include:

- the affected version or commit and the operating system;
- steps to reproduce, with a minimal workspace if possible;
- the impact you see (for example, a secret that shows up in plain text in a commit, log, export,
  CLI report or MCP response).

Never send real credentials in the report; use test values.

## What to expect

- Acknowledgment within 3 business days.
- An initial assessment, with severity and a plan, within 10 business days.
- A heads-up when the fix ships, and credit in the public advisory if you'd like.

We ask that the vulnerability not be disclosed before the fix ships or 90 days pass, whichever
comes first.

## Scope

In scope: the desktop app, the CLI, the MCP server, the local Secret Engine, the Plugin SDK and the
official plugins in this repository. We're especially interested in the
[secret leak guarantees](docs/security-model.md#secret-leak-guarantees) and the
[dispatch limits](docs/security-model.md#dispatch-limits).

Out of scope, by design and documented: an installed plugin runs with the user's access
([plugins.md](docs/plugins.md)), the Python node is not a sandbox ([flows.md](docs/flows.md)), and
the Secret Manager emulator hands development secrets to local processes
([secret-engine.md](docs/secret-engine.md)).

## Supported versions

Until the first stable release, only the `main` branch receives security fixes.
