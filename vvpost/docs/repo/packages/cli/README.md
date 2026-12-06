**English** · [Português](https://github.com/victorverdoodt/vvpost-community/blob/main/packages/cli/README.pt-BR.md)

# vvpost

The [VVPost](https://github.com/victorverdoodt/vvpost-community) CLI for CI/CD. It runs a VVPost
workspace's test scenarios and flows without opening the app, on the same engine the app uses: what
passes in the app passes in the pipeline.

```sh
npx vvpost run --workspace . --env staging --junit reports/junit.xml
```

- `vvpost run`: scenarios and flows, with filters, a per-environment matrix, JUnit and JSON. Exits
  with 0 (passed), 1 (failed), 2 (configuration error) or 130 (interrupted).
- `vvpost list`, `vvpost validate`, `vvpost export`, `vvpost import` and `vvpost docs`.
- CI secrets stay in memory only (`VVPOST_SECRET_<NAME>`, `--secrets`, `--var`), and the Secret
  Sanitizer runs on every output.
- `vvpost-mcp`: the VVPost MCP server (stdio or HTTP) for AI agents.

Requires Node.js {{> value packages/cli/package.json#engines.node version}} or newer. No runtime dependencies; the official plugins ship in the package.

Full guide: [docs/cli.md](https://github.com/victorverdoodt/vvpost-community/blob/main/docs/cli.md).
Apache 2.0 license.
