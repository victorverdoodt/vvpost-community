**English** · [Português](packaging.pt-BR.md)

# Packaging and distribution

How to build the app installers, the CLI's npm package (`npx vvpost`) and the build with the
Enterprise module, and what's still missing to publish each one. Nothing here publishes anything
on its own: app stores and npm are manual steps for the maintainer, and a GitHub Release comes from
pushing a `v*` tag.

## App installers

The app is packaged with [electron-builder](https://www.electron.build), configured in
[`electron-builder.config.cjs`](../electron-builder.config.cjs). The installer doesn't ship
`node_modules`: undici, Fastify, Kysely, ajv and the engine are already in the electron-vite
bundle, so the package is `out/` (without source maps), the icons and, outside `app.asar`, the
official plugins (`resources/plugins`) and the `vvpost` command (`resources/bin`).

```sh
npm ci
npm run dist                 # installers for the current OS in dist/
npm run dist -- --linux      # Linux only (.deb and .tar.xz)
npm run dist:dir             # just the unpacked folder (dist/linux-unpacked, dist/win-unpacked...)
npm run check:installer      # checks each installer's size against perf-budgets.json
```

| OS | Artifacts | Notes |
| --- | --- | --- |
| Windows | `VVPost-<version>-win-x64.exe` (NSIS, per user, with folder choice) and the portable version as `-win-x64.zip` and `-win-x64.7z` (extract and open `VVPost.exe`; the `.7z` is smaller and needs 7-Zip) | Compressed with LZMA (7-Zip). The `.zip` and `.7z` are outside the size budget |
| macOS | `VVPost-<version>-mac-arm64.dmg` and `-x64.dmg`, plus the `.zip` files | Hardened Runtime and notarization ready. Only builds on a Mac |
| Linux | `VVPost-<version>-linux-amd64.deb` and `-x64.tar.xz` | xz level 9. AppImage is optional: `npm run dist -- --linux AppImage` (~100 MB, outside the budget) |

### Size (budget < {{> value perf-budgets.json#installerMB.max}} MB)

`installerMB` in `perf-budgets.json` (MiB, as Explorer and `du -h` show it) with `enforce: true`:
`npm run check:installer` fails if a `.dmg`, `.deb` or `.tar.xz` goes over {{> value perf-budgets.json#installerMB.max}} MB, or if the `.exe`
goes over {{> value perf-budgets.json#installerMB.exeMax}} MB (`exeMax`, Windows' own budget, explained below), or if the Intel Mac `.dmg` goes over
{{> value perf-budgets.json#installerMB.dmgX64Max}} MB (`dmgX64Max`, also below). What weighs is Electron itself:
the executable is ~220 MB and, compressed, ~65 MB; the app (`app.asar`) is ~3 MB compressed. To fit
the budget:

- only the Chromium locales the UI uses (`pt-BR` and `en-US`, ~8 MB less);
- no SwiftShader (software Vulkan and WebGL), which the app doesn't use because it runs with
  software compositing; `installer/after-pack.cjs` removes the files on Linux, on Windows and, on macOS,
  from inside the Electron Framework (afterPack runs before signing, which covers the whole `.app`);
- `.dmg` in ULMO (LZMA) instead of electron-builder's UDZO (zlib), converted by `hdiutil` in
  `installer/after-all-artifacts.cjs` (ULMO opens since macOS 10.15; Electron 44 requires 12),
  ~18 MB less;
- `.deb` with xz level 9 (fpm's default is 3, which left the package at ~100 MB) on a single
  thread (`XZ_DEFAULTS=-T1` in `electron-builder.config.cjs`: xz 5.6+ is multithreaded by default,
  which splits the data into blocks and adds ~0.5 MB);
- on Windows, no `dxcompiler.dll` and `dxil.dll` (the DirectX 12 shader compiler, only for
  WebGPU), ~7 MB less in the installer;
- NSIS with `differentialPackage: false`: the 7z comes out solid instead of one file at a time (the
  differential package only serves electron-updater, which the app doesn't use), ~9 MB less.

On Linux (Electron 44.9.3), the `.deb` is 83.6 MB and the `.tar.xz` 82.9 MB. The packaged app
opens in ~301 ms, with ~207 MB of idle PSS (measured before private memory became the metric), the same as the `out/` build
(`npm run bench -- --app dist/linux-unpacked/vvpost-desktop`).

On Windows 10 (Electron 44.9.3, unsigned), the `.exe` is **93.2 MB**. Installed silently
(`/S /D=<folder>`) in ~23 s, the app opens in ~660 ms with ~138 MB of RAM (private bytes) and
`vvpost.cmd` responds. The floor is Electron itself: `VVPost.exe` (235 MB) compresses to ~69 MB
with the BCJ filter, the only one NSIS's extractor reads (with BCJ2 it would be ~61 MB, but NSIS
can't decompress it), and `resources.pak` (12 MB) is already compressed. Reaching {{> value perf-budgets.json#installerMB.max}} MB on Windows
would require a different installer format, which is why the `.exe` has its own {{> value perf-budgets.json#installerMB.exeMax}} MB budget. The
build requires Node {{> value package.json#engines.node version}}+.

On macOS (Electron 44.9.3, unsigned, measured by the release workflow on a branch on 12/14, 0.5.21),
the Apple Silicon `.dmg` is **85.2 MB** and the Intel Mac one **96.5 MB**. With the default UDZO they
were 107.8 and 110.5 MB; ULMO took off ~18 and ~13 MB and SwiftShader another ~4.5 and ~1.3 MB. The
x64 Electron binary is ~11 MB bigger than the arm64 one, which is why the x64 `.dmg` has its own
{{> value perf-budgets.json#installerMB.dmgX64Max}} MB budget (`dmgX64Max`).

### Signing

No certificate lives in the repository. electron-builder signs when it finds the environment
variables below and, without them, produces an unsigned installer (with a warning).

| OS | What's needed | Variables |
| --- | --- | --- |
| Windows (`.pfx` certificate) | A code signing certificate (OV or EV) | `WIN_CSC_LINK` (path or base64 of the `.pfx`), `WIN_CSC_KEY_PASSWORD`, `VVPOST_WIN_PUBLISHER` (exact certificate name) |
| Windows (Azure Trusted Signing) | A Trusted Signing account and a certificate profile | `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_TRUSTED_SIGNING_ENDPOINT`, `AZURE_CODE_SIGNING_ACCOUNT`, `AZURE_CERTIFICATE_PROFILE`, `VVPOST_WIN_PUBLISHER` |
| macOS | Apple Developer Program, a "Developer ID Application" certificate and an App Store Connect key for notarization | `CSC_LINK`, `CSC_KEY_PASSWORD`, `APPLE_TEAM_ID`, `APPLE_API_KEY` (`.p8` file), `APPLE_API_KEY_ID`, `APPLE_API_ISSUER` |
| Linux | Nothing: electron-builder doesn't sign `.deb` and `.tar.xz` | |

macOS notarization turns on by itself when `APPLE_TEAM_ID` is set. The Hardened Runtime
entitlements live in `installer/mac/entitlements.mac.plist` (V8 JIT only). Electron's `RunAsNode`
fuse must stay on: the installer's `vvpost` command and the plugins run with
`ELECTRON_RUN_AS_NODE`.

### The `vvpost` command in the installer

The CLI ships with the app and runs on the app's Electron in Node mode, with no Node installation
needed.

| OS | Location |
| --- | --- |
| Linux (`.deb`) | `/usr/bin/vvpost` (the app is `vvpost-desktop`) |
| Linux (`.tar.xz`) | `<folder>/resources/bin/vvpost` |
| Windows | `%LOCALAPPDATA%\Programs\VVPost\resources\bin\vvpost.cmd` (default folder); add `resources\bin` to `PATH` |
| macOS | `/Applications/VVPost.app/Contents/Resources/bin/vvpost`; to use it in the terminal: `ln -s /Applications/VVPost.app/Contents/Resources/bin/vvpost /usr/local/bin/vvpost` |

The packaged app uses the same data folder as development and the CLI (`~/.config/vvpost`,
`%APPDATA%\vvpost`, `~/Library/Application Support/vvpost`), so plugins installed from the
Extensions and Plugins apply to both.

## CLI npm package (`npx vvpost`)

The `vvpost` package lives in [`packages/cli`](../packages/cli). `npm run build:cli` produces a
CommonJS bundle for Node {{> value packages/cli/package.json#engines.node version}}+ with the CLI (`vvpost`) and the MCP server (`vvpost-mcp`), with no
runtime dependencies, and copies the official plugins and the license. The build fails if any file
in the bundle imports Electron or if the package version differs from the app's.

```sh
npm run build && npm run build:cli
node scripts/e2e-cli.mjs --npm             # packs with npm pack, installs the .tgz and runs the E2E on it
cd packages/cli && npm pack --dry-run      # what goes to the registry (~0.6 MB compressed)
```

Check that the `vvpost` name is still free on npm before the first publish. To publish:
`npm login` (or the `NPM_TOKEN` secret) and `npm publish` inside `packages/cli`, or the release
workflow with `publish_npm` checked. `publishConfig` already asks for `access: public` and
`provenance` (provenance only works when publishing from GitHub Actions).

## Build with the Enterprise module

The Enterprise module is commercial and lives in the private `vvpost-enterprise` repository. This
repository has none of it: only the extension point that loads it. To build an installer with the
module:

```sh
# in vvpost-enterprise
npm ci && npm run build
# in vvpost-community
VVPOST_ENTERPRISE_DIR=../vvpost-enterprise npm run dist
```

With the variable set, the module's compiled `dist/` (without the runner, which is a server) and
its `package.json` go into `resources/enterprise`, and the artifacts get the `-enterprise` suffix.
The packaged app looks for `resources/enterprise/dist/index.js` and, if it exists, uses it as the
module (`setBundledEnterpriseModule`); `VVPOST_ENTERPRISE_MODULE` still takes precedence. Without
the variable, the build is Community, and `npm run check:installer` fails if a Community build has
`resources/enterprise`. Enterprise installers must not go anywhere public.

## Release workflow

The version lives in the root `package.json`. `npm run version:set 0.4.0-beta` (`scripts/set-version.mjs`)
writes it to the lockfile, the CLI's npm package, the beta notice in both READMEs and the site (version and
download links); the app's About, `vvpost --version` and the MCP server read it from `package.json` at build
time. `npm test` fails if any of those files cites another version, so they can't drift apart.

To ship a version, open a PR with `npm run version:set X.Y.Z` and merge it. That's all: when the merge
reaches `main`, [`.github/workflows/release-tag.yml`](../.github/workflows/release-tag.yml) sees that
`package.json` changed, checks every file is at the new version, creates the `vX.Y.Z` tag on the merge commit
and starts the release on it. The tag comes from `package.json`, so it can't disagree with it, and nobody has to
push a tag by hand. If the tag already exists (a merge that touched `package.json` without changing the
version), it does nothing. Merging a version bump publishes a release, so only bump in a PR meant to ship.
A tag created by a workflow doesn't fire another workflow's `push: tags` (a GitHub rule against loops), so
`release-tag.yml` starts the release with `workflow_dispatch` on the tag, which the release treats like a
pushed tag.

[`.github/workflows/release.yml`](../.github/workflows/release.yml) has two triggers:

- **A `v*` tag** (created by `release-tag.yml`, or pushed by hand, which still works): it first checks that the repository is already at the tag's version and stops if
  not, then builds the Windows and Linux installers with that version (in the file names and in About), checks
  their size and creates a GitHub Release with the files, `SHA256SUMS.txt` and `SHA256SUMS.txt.sig.json` (the sums signed
  with the release key, Ed25519 and ML-DSA-65, by `scripts/sign-sums.mjs` on Node 24; without the `RELEASE_SIGNING_KEY`
  secret the release goes out unsigned, with a warning). Every release is a full release marked Latest, even with a
  suffix (`-beta`, `-rc.1`), so `/releases/latest` always resolves. Without the signing secrets the installers are unsigned, and
  the release notes say so (Windows SmartScreen: **More info** → **Run anyway**).
- **By hand on a branch** (Actions → Release → Run workflow): Windows, macOS and Linux as workflow artifacts,
  with no release, plus the npm package, only published with `publish_npm` checked.

The repository secrets and variables it uses are those in the signing table, plus `NPM_TOKEN` and `RELEASE_SIGNING_KEY`
(the release key file, as `vvpost plugin keygen` writes it: the Ed25519 and the ML-DSA-65 blocks; only for the sums, not the
plugin curation key).

Whoever downloads checks the installer with `vvpost release verify <folder>`, with the installer, `SHA256SUMS.txt` and
`SHA256SUMS.txt.sig.json` in the folder: both signatures against the release key pinned in VVPost
(`packages/core/src/release-sums.ts`) and the SHA-256 of every file the sums list.

## What the maintainer needs to provide

- **Windows**: a code signing certificate (OV/EV `.pfx`) or an Azure Trusted Signing account,
  configured as repository secrets.
- **macOS**: an Apple Developer Program account, a "Developer ID Application" certificate exported
  as `.p12` and an App Store Connect API key for notarization.
- **npm**: an npm account with the `vvpost` name reserved and an automation token (`NPM_TOKEN`).
- **CLA**: legal review of the text in [CLA.md](CLA.md), the `cla-signatures` branch and the
  `CLA_ENABLED=true` repository variable to turn on the signing workflow.
- **GitHub Actions minutes** (or a self-hosted runner) for the release workflow, since macOS only
  packages on a Mac.
