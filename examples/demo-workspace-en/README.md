# Demo project

A ready-made VVPost project for exploring the app, in the flow format: a corporate base with
OAuth2 and two child bases with inheritance and overrides (each one a base flow in
`flows/<id>/`, with one request flow per endpoint), test scenarios that pass and fail, a checkout
flow, a PIX charge that opens as a request (Simple view), two environments (with a missing secret
in Staging) and the project documentation built on the C4 model, one of the available templates
(`vvpost.docs.json`, `docs/project.md`, a guide in `docs/integration-guide.md` and the diagram
`docs/diagramas/charge.mmd`). The English documentation screenshots come from this project
(`VVPOST_LOCALE=en node scripts/docs-screenshots.mjs`); `examples/demo-workspace` is the same
project in Portuguese.

In the app, **Demo project** on the start screen does all of this for you: it copies this folder to
`Documents/VVPost`, fills in the secret and starts the mock API. From the source, the mock API runs with `node scripts/demo-server.mjs` (port 4010) and answers what the endpoints,
scenarios and flows call. To use it, copy this folder out of the repository and open the copy in
VVPost: the app writes `.vvpost/` and local secrets inside the project.

The Development `CLIENT_SECRET` is `demo-secret` (set it in the Secrets module); the Staging
`PAYMENTS_TOKEN` is left missing on purpose.
