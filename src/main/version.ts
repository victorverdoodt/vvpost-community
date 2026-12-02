// A versão do VVPost vem do package.json da raiz (o Vite põe só este campo no bundle). O CLI e o
// servidor MCP usam esta; o app usa app.getVersion(), que lê o mesmo package.json.
// Para mudar a versão: npm run version:set X.Y.Z (scripts/set-version.mjs).
import { version } from '../../package.json'

export const VVPOST_VERSION: string = version
