import { registerFactSource } from '@vvpost/core/docs/backend-facts'
import { EXTRACTOR_SOURCES } from '@vvpost/extractors'

// O núcleo não lê código: os extratores vêm dos plugins oficiais por linguagem. A suíte registra todos, como se os
// oficiais da stack estivessem instalados (test/official-extractors.test.ts confere que os plugins dão o mesmo).
for (const s of EXTRACTOR_SOURCES) registerFactSource(s)
