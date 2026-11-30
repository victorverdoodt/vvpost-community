import type { Catalog } from '..'
import shell from './shell'

/**
 * Catálogo inglês, um arquivo por área (cada etapa da localização acrescenta a sua). Uma chave fica
 * num arquivo só: o test/i18n.test.ts confere duplicatas, chaves sem tradução e as que sobraram.
 */
const catalog: Catalog = { ...shell }

export default catalog
