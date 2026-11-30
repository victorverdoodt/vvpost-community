import type { Catalog } from '..'
import requests from './requests'
import shell from './shell'

/**
 * Catálogo inglês, um arquivo por área (cada etapa da localização acrescenta a sua). Uma chave fica
 * num arquivo só: o test/i18n.test.ts confere duplicatas, chaves sem tradução e as que sobraram.
 */
const catalog: Catalog = { ...shell, ...requests }

export default catalog
