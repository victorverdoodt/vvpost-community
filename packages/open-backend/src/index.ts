/**
 * Open Backend: o contrato técnico de um backend num texto de uma linha por objeto (`.obk`). O pacote não depende do
 * VVPost: notação do contrato (v0), documento genérico (v1), tipos em estilo TypeScript sobre JSON Schema e a
 * conversão de OpenAPI 3.x.
 */
export * from './model'
export { emitType, parseType, TypeSyntaxError, type JsonSchema } from './types'
export { emitOpenBackend, parseOpenBackend, ObSyntaxError, OB_VERSION } from './notation'
export { canonical, emitObDocument, parseObDocument, OB_DOCUMENT_VERSION, type ObDocument, type ObRoot } from './document'
export { fromOpenApi } from './openapi'
export { setTranslator, type ObTranslator, type ObVars } from './i18n'
