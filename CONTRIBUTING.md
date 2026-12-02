**English** · [Português](CONTRIBUTING.pt-BR.md)

# Contributing to VVPost

Thanks for your interest! This guide explains how to propose changes to VVPost Community. By
taking part, you agree to follow the [code of conduct](CODE_OF_CONDUCT.md).

## Before you start

- **Bugs:** search the [issues](https://github.com/victorverdoodt/vvpost-community/issues) to see
  whether it's already been reported; if not, open one with the bug template, steps to reproduce
  and the version.
- **New features:** open an issue with the feature request template before writing a large change.
  That way we agree on the design first and nobody's work goes to waste. The
  [architecture](docs/architecture.md) and the [security model](docs/security-model.md) explain the
  contracts the code follows.
- **Vulnerabilities:** never in a public issue. See [SECURITY.md](SECURITY.md).

## Development environment

Requirements: Node.js 22.19+, Git and, for the Python node, Python 3.

```bash
git clone https://github.com/victorverdoodt/vvpost-community.git
cd vvpost-community
npm ci
npm run dev
```

How the code is organized and every command are in [docs/development.md](docs/development.md).

## Before opening the PR

Run what CI runs:

```bash
npm run typecheck
npm test
npm run build
npm run test:e2e   # on Linux without a display: xvfb-run -a npm run test:e2e
npm run bench      # on Linux without a display: xvfb-run -a npm run bench
```

A budget in `perf-budgets.json` with `enforce: true` fails the build. If your change affects cold
start or idle RAM, include the before and after benchmark numbers in the PR.

## Project rules

Some rules hold up VVPost's guarantees; a PR that breaks them won't be merged:

- **Secrets never leave in plain text.** Anyone who adds a new output path (file, IPC, log,
  network, response to the AI) adds a case to `test/secret-leaks.test.ts`
  ([guarantees](docs/security-model.md#secret-leak-guarantees)).
- **The engine is plain Node.** `packages/core` doesn't import Electron or the renderer, and
  `test/core-boundary.test.ts` checks that. The app, the CLI and MCP all call the same engine.
- **Explicit IPC.** Every new channel is declared in `src/shared/ipc.ts` and exposed in the
  preload. The renderer runs with `sandbox` and `contextIsolation`, without `nodeIntegration`.
- **Versioned schemas.** A breaking change to a schema requires a new version and a migration
  ([versioning](docs/architecture.md#schema-versioning)).
- **UI through the design system.** Use the components and tokens in
  `src/renderer/src/design-system` (`tokens/tokens.css` is the only source of colors, fonts and
  radii); no hand-rolled colors or buttons.
- **No proprietary logic.** The core only defines extension points for the Enterprise module
  ([extension points](docs/architecture.md#extension-points-for-the-enterprise-module)); commercial
  business rules don't belong in this repository.

## Commits and pull requests

- One PR per topic, small enough to review. UI changes include a screenshot.
- Commit messages describe what changes and why. The project's history is written in Portuguese,
  and either Portuguese or English is fine.
- Update the docs in the same PR: the guide in `docs/` that the feature affects. Docs are
  English-first (`name.md`) with a Portuguese version alongside (`name.pt-BR.md`); keep both in
  sync, and each one links to the other at the top.
- Fill in the PR template, including what you verified.

## Releases

The version lives in the root `package.json`. Don't change it in a regular PR: merging a version bump
to `main` publishes a release. To ship one, a PR with `npm run version:set X.Y.Z` (which updates the
lockfile, the CLI package, the READMEs and the site together); on merge, the `vX.Y.Z` tag and the release
are created automatically. Details in [docs/packaging.md](docs/packaging.md#release-workflow).

## Contribution license

VVPost Community is Apache 2.0. By contributing, you license your contribution under the same
terms. The project asks outside contributors to sign a CLA (Contributor License Agreement, modeled
on the Apache ICLA) before their first merge. The text and the step-by-step are in
[docs/CLA.md](docs/CLA.md): on your first PR, a bot asks you to reply with
`Li o CLA e concordo com os termos.` ("I have read the CLA and agree to its terms."), and the
signature covers your future PRs.
