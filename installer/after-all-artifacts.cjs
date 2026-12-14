// Depois de gerar todos os instaladores: o .dmg do macOS sai em UDZO (zlib), o único formato comprimido
// do electron-builder 26 além de UDBZ e ULFO. O ULMO (LZMA) é bem menor e abre desde o macOS 10.15; o
// Electron 44 já pede o 12. O hdiutil converte no próprio Mac (o .dmg só se gera num Mac) e o .blockmap
// sai, porque descreve o arquivo antigo e só serve ao electron-updater, que o app não usa.
// Com UDZO, o .dmg da 0.5.21 tinha 107,8 MB (arm64) e 110,5 MB (x64), acima da meta de 95 MB.
const { execFileSync } = require('node:child_process')
const { renameSync, rmSync } = require('node:fs')

exports.default = async function afterAllArtifactBuild(result) {
  if (process.platform !== 'darwin') return []
  for (const file of result.artifactPaths.filter((p) => p.endsWith('.dmg'))) {
    const tmp = file.replace(/\.dmg$/, '.ulmo.dmg')
    rmSync(tmp, { force: true })
    execFileSync('hdiutil', ['convert', file, '-format', 'ULMO', '-o', tmp], { stdio: 'inherit' })
    renameSync(tmp, file)
    rmSync(`${file}.blockmap`, { force: true })
  }
  return []
}
