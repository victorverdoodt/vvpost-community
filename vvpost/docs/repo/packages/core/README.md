**English** · [Português](README.pt-BR.md)

# @vvpost/core

The VVPost engine in plain Node, with no Electron and no UI. Its clients: the app (main process,
via IPC from the renderer), the `vvpost` CLI (`src/main/cli`) and the MCP server (`src/main/mcp`).

| Module | What it does |
| --- | --- |
| `connectors/` | Workspace reading, connector inheritance, `{{VAR}}` variables, headless auth and the registry |
| `http/` | Undici dispatcher (keep-alive pool, cancellation, typed errors, mTLS) |
| `scenarios/` | Scenario matrix and assertion engine |
| `flows/` | Context Engine (`$nodes`, topological order), Python node and plugin nodes |
| `plugins/` | Plugin manager, one sandboxed process per plugin |
| `sandbox/` | Network rules for plugins and the Python node, and the Linux network namespace |
| `policy/` | Dispatch limits (`RequestGuard`) for the AI and plugins |
| `sanitizer.ts`, `secrets.ts` | Secret Sanitizer and the sensitive-name rules |
| `session.ts`, `run.ts` | The engine assembled for the CLI and runners; scenario and flow execution shared with the app |
| `open-backend/` | VVPost on top of [`@vvpost/open-backend`](https://github.com/victorverdoodt/open-backend): project files in `.obk`, the catalog and the backend contract as Open Backend |
| `types.ts` | Engine types; `src/shared/ipc.ts` re-exports them for the renderer |

The package exports TypeScript directly (like `@vvpost/schemas`) and is bundled by whoever uses it:
`@vvpost/core` for the index and `@vvpost/core/<path>` for each module, for example
`@vvpost/core/connectors/auth`. It may only import Node, itself, `@vvpost/schemas`, `@vvpost/open-backend`, `undici` and `marked`;
`test/core-boundary.test.ts` checks that.
