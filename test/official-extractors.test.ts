import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { PluginManager } from '@vvpost/core/plugins'
import { extractorFactSources, OFFICIAL_EXTRACTORS } from '@vvpost/core/docs/facts/plugin-extractors'
import { readBackendFacts } from '@vvpost/core/docs/facts/read'
import { integrationsSource } from '@vvpost/core/docs/facts/integrations'
import { schedulesSource } from '@vvpost/core/docs/facts/schedules'
import { validatePluginManifest } from '@vvpost/schemas'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
// O script é .mjs sem tipos e fica fora dos projetos do tsc: importado pelo caminho.
const { OFFICIAL_EXTRACTOR_PACKAGES } = (await import(pathToFileURL(join(ROOT, 'scripts', 'official-extractors.mjs')).href)) as {
  OFFICIAL_EXTRACTOR_PACKAGES: { id: string; detect: string[] }[]
}
const base = mkdtempSync(join(tmpdir(), 'vvpost-official-'))
afterAll(() => rmSync(base, { recursive: true, force: true }))

function write(root: string, files: Record<string, string>) {
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, f)), { recursive: true })
    writeFileSync(join(root, f), text)
  }
}

// Um repositório com um pouco de cada ecossistema.
const REPO: Record<string, string> = {
  'api/Api.csproj': '<Project Sdk="Microsoft.NET.Sdk.Web" />',
  'api/Cep.cs': 'public class ViaCep(HttpClient http) : IConsultaCep\n{\n    Task X() => http.GetAsync("https://viacep.com.br/ws/1/json/");\n}\n',
  'api/Program.cs': 'builder.Services.AddHttpClient("enrichment");\nvar s3 = new AmazonS3Client(cfg["Storage:Url"]);\n',
  'api/Limpeza.cs': 'public class LimpezaAnexos : BackgroundService\n{\n  async Task X() { using var t = new PeriodicTimer(TimeSpan.FromHours(1)); }\n}\n',
  'web/package.json': '{ "name": "web" }',
  'web/src/cep.ts': "export const cep = axios.create({ baseURL: process.env.CEP_URL })\ncron.schedule('0 3 * * *', () => limpar())\n",
  'worker/pyproject.toml': '[project]\nname = "w"\n',
  'worker/app.py': 'client = httpx.Client(base_url=settings.BUREAU_URL)\n',
  'svc/pom.xml': '<project />',
  'svc/src/Correio.java': '@FeignClient(name = "correio", url = "${correio.url}")\npublic interface CorreioClient {}\n',
  'infra/main.tf': 'resource "aws_scheduler_schedule" "noturno" {\n  schedule_expression = "cron(0 3 * * ? *)"\n  schedule_expression_timezone = "America/Sao_Paulo"\n}\n'
}

describe('extratores oficiais por ecossistema (official/<id> do vvpost-plugins)', () => {
  it('a detecção do núcleo e os pacotes declaram os mesmos ecossistemas e arquivos-marca', () => {
    expect(OFFICIAL_EXTRACTOR_PACKAGES.map((p) => [p.id, p.detect])).toEqual(OFFICIAL_EXTRACTORS.map((x) => [x.id, [...x.detect]]))
  })

  it('montados pelo script, carregados como plugin, dão os mesmos fatos que as fontes do núcleo', async () => {
    const out = join(base, 'official')
    execFileSync(process.execPath, [join(ROOT, 'scripts', 'build-official-extractors.mjs'), out], { stdio: 'pipe' })
    const repo = mkdtempSync(join(base, 'repo-'))
    write(repo, REPO)
    const userData = mkdtempSync(join(base, 'ud-'))
    // A pasta montada é a pasta de plugins do usuário: o mesmo caminho de um plugin instalado.
    const manager = new PluginManager({ officialDir: join(base, 'nenhum'), userDir: out, stateFile: join(userData, 'plugins.json') })
    try {
      const entries = await manager.extractors()
      expect(entries.map((e) => e.pluginId).sort()).toEqual(OFFICIAL_EXTRACTORS.map((x) => x.id).sort())
      for (const e of entries) {
        const { readFileSync } = await import('node:fs')
        expect(validatePluginManifest(JSON.parse(readFileSync(join(out, e.pluginId, 'vvpost-plugin.json'), 'utf8'))).ok).toBe(true)
      }
      const sources = entries.flatMap((e) => extractorFactSources(e).sources)
      const viaPlugin = await readBackendFacts(repo, { sources })
      const viaCore = await readBackendFacts(repo, { sources: [integrationsSource, schedulesSource] })
      const key = (f: { kind: string; name: string; file: string; line: number; detail?: string }) => `${f.kind}:${f.name} ${f.file}:${f.line} ${f.detail ?? ''}`
      expect(viaPlugin.facts.map(key).sort()).toEqual(viaCore.facts.map(key).sort())
      expect(viaPlugin.facts.map((f) => `${f.kind}:${f.name}`).sort()).toEqual(
        expect.arrayContaining(['integration:ViaCep', 'integration:enrichment', 'integration:s3', 'integration:cep', 'integration:client', 'integration:correio', 'schedule:LimpezaAnexos', 'schedule:aws_scheduler_schedule.noturno'])
      )
    } finally {
      await manager.shutdown()
    }
  }, 60_000)
})
