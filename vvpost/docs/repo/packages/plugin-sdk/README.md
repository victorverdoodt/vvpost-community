**English** · [Português](https://github.com/victorverdoodt/vvpost-community/blob/main/packages/plugin-sdk/README.pt-BR.md)

# @vvpost/plugin-sdk

Types for the VVPost plugin API (`apiVersion: 1`), plus `definePlugin` and `PluginError`. The full
guide, with the manifest, `ctx` and the **trust model**, is in
[docs/plugins.md](../../docs/plugins.md).

The host doesn't provide this package at runtime: a plugin can bundle it or use it only for types
via JSDoc, like the official plugins in [`plugins/`](../../plugins):

```js
// @ts-check
/** @type {import('@vvpost/plugin-sdk').PluginModule} */
module.exports = {
  nodes: {
    'acme.greet': { run: (ctx) => `Hello, ${ctx.config.name}!` }
  }
}
```

| Export | What it is |
| --- | --- |
| `PluginModule` | What the plugin's `main` exports: `{ nodes, adapters }` |
| `NodeContext`, `AdapterContext` | The `ctx` for `run` and `send` |
| `HttpRequest`, `HttpResponse`, `HttpError` | `ctx.http.send` |
| `AdapterResult` | `{ data, status?, headers? }`, what an adapter returns |
| `definePlugin(plugin)` | Returns the object itself (useful for type checking) |
| `PluginError(message, code?)` | An `Error` with a `code`, shown on the node as `[code] message` |

The manifest schema (`vvpost-plugin.json`) is `plugin.json` in
[`@vvpost/schemas`](../schemas/schemas/plugin.json).
