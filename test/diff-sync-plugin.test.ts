import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { factsInText } from '@vvpost/core/docs/backend-facts'
import { diffSync } from '@vvpost/core/docs/diff-sync'
import { extractorFactSources } from '@vvpost/core/docs/facts/plugin-extractors'
import { EXTRACTOR_SOURCES } from '@vvpost/extractors'

// No app o núcleo não lê código: os fatos vêm dos extratores oficiais (plugins do vvpost-plugins). Aqui o sync pelo
// diff roda só com um extrator de plugin que devolve os fatos de packages/extractors, como o oficial: a citação e as
// montagens de roteador precisam valer por esse caminho também (a bancada achou as duas pendências que não fechavam).
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
const git = (cwd: string, ...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd, encoding: 'utf8' })
function write(dir: string, files: Record<string, string>) {
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true })
    writeFileSync(join(dir, p), t)
  }
}
function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-diff-plugin-'))
  dirs.push(dir)
  write(dir, { 'api/vvpost.docs.json': '{}', ...files })
  git(dir, 'init', '-q')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', 'inicio')
  return dir
}

const kinds = [...new Set(EXTRACTOR_SOURCES.flatMap((s) => s.kinds))]
const sources = extractorFactSources({
  pluginId: 'vvpost-extractor-teste',
  pluginName: 'Extrator de teste',
  version: '1.0.0',
  extractor: { id: 'teste', kinds, files: ['**/*'] } as never,
  invoke: async (files) => ({ objects: files.flatMap((f) => factsInText(f.path, f.text, EXTRACTOR_SOURCES)) })
}).sources

describe('sync pelo diff com os fatos de um extrator de plugin', () => {
  it('a migration citada pelo arquivo (`0003_x.sql`) fecha a pendência', async () => {
    const dir = repo({
      'src/db/migrations/0001_criar_pedidos.sql': 'CREATE TABLE pedidos (id text);\n',
      'api/docs/dados.md': '# Dados\n\n| Arquivo | O que faz |\n| --- | --- |\n| `0001_criar_pedidos.sql` | Cria a tabela `pedidos` |\n'
    })
    write(dir, { 'src/db/migrations/0003_adicionar_observacao_pedidos.sql': 'ALTER TABLE pedidos ADD COLUMN observacao varchar(500);\n' })
    const antes = await diffSync(join(dir, 'api'), { apply: false, sources })
    expect(antes.pending).toEqual([expect.objectContaining({ kind: 'migration', name: '0003_adicionar_observacao_pedidos' })])
    write(dir, { 'api/docs/dados.md': '# Dados\n\n| Arquivo | O que faz |\n| --- | --- |\n| `0001_criar_pedidos.sql` | Cria a tabela `pedidos` |\n| `0003_adicionar_observacao_pedidos.sql` | Adiciona `observacao` |\n' })
    expect((await diffSync(join(dir, 'api'), { apply: false, sources })).pending).toEqual([])
  })

  it('a rota do APIRouter ganha o prefixo do include_router e a página a cita com o nome do parâmetro', async () => {
    const perfil = (stats: boolean) => `from fastapi import APIRouter\nrouter = APIRouter()\n@router.get('/{username}')\ndef obter(username: str): ...\n${stats ? "@router.get('/{username}/stats')\ndef stats(username: str): ...\n" : ''}`
    const conector = (extra: object[]) => JSON.stringify({ id: 'conduit', name: 'Conduit', version: '1.0.0', config: { baseUrl: 'http://localhost:8000' }, endpoints: [{ id: 'perfil', name: 'Perfil', method: 'GET', path: '/api/profiles/{username}' }, ...extra] })
    const dir = repo({
      'app/api/routes/profiles.py': perfil(false),
      'app/api/routes/api.py': "from fastapi import APIRouter\nfrom app.api.routes import profiles\nrouter = APIRouter()\nrouter.include_router(profiles.router, prefix='/profiles')\n",
      'app/main.py': "from fastapi import FastAPI\nfrom app.api.routes.api import router as api_router\napp = FastAPI()\napp.include_router(api_router, prefix='/api')\n",
      'api/connectors/conduit.connector.vvpost.json': conector([]),
      'api/docs/perfis.md': '# Perfis\n\n`GET /api/profiles/{username}` devolve o perfil.\n'
    })
    write(dir, { 'app/api/routes/profiles.py': perfil(true) })
    expect((await diffSync(join(dir, 'api'), { apply: false, sources })).pending).toEqual([expect.objectContaining({ kind: 'route', name: 'GET /api/profiles/{}/stats' })])
    write(dir, {
      'api/connectors/conduit.connector.vvpost.json': conector([{ id: 'stats', name: 'Números', method: 'GET', path: '/api/profiles/{username}/stats' }]),
      'api/docs/perfis.md': '# Perfis\n\n`GET /api/profiles/{username}` devolve o perfil e `GET /api/profiles/{username}/stats` os números.\n'
    })
    expect((await diffSync(join(dir, 'api'), { apply: false, sources })).pending).toEqual([])
  })

  it('a base da API (`/api` na URL do servidor) que o catálogo não repete sai da rota montada', async () => {
    const perfil = (stats: boolean) => `from fastapi import APIRouter\nrouter = APIRouter()\n@router.get('/{username}')\ndef obter(username: str): ...\n${stats ? "@router.get('/{username}/stats')\ndef stats(username: str): ...\n" : ''}`
    // A URL base vem de variável: o `/api` não aparece no catálogo, só no código (prefix=settings.api_prefix).
    const conector = (extra: object[]) => JSON.stringify({ id: 'conduit', name: 'Conduit', version: '1.0.0', config: { baseUrl: '{{baseUrl}}' }, endpoints: [{ id: 'perfil', name: 'Perfil', method: 'GET', path: '/profiles/{username}' }, ...extra] })
    const dir = repo({
      'app/core/config.py': "class Settings:\n    api_prefix: str = '/api'\n",
      'app/api/routes/profiles.py': perfil(false),
      'app/api/routes/api.py': "from fastapi import APIRouter\nfrom app.api.routes import profiles\nrouter = APIRouter()\nrouter.include_router(profiles.router, prefix='/profiles')\n",
      'app/main.py': "from fastapi import FastAPI\nfrom app.api.routes.api import router as api_router\napp = FastAPI()\napp.include_router(api_router, prefix=settings.api_prefix)\n",
      'api/connectors/conduit.connector.vvpost.json': conector([]),
      'api/docs/perfis.md': '# Perfis\n\n`GET /profiles/{username}` devolve o perfil.\n'
    })
    write(dir, { 'app/api/routes/profiles.py': perfil(true) })
    expect((await diffSync(join(dir, 'api'), { apply: false, sources })).pending).toEqual([expect.objectContaining({ kind: 'route', name: 'GET /profiles/{}/stats', action: expect.stringContaining('fora do catálogo') })])
    write(dir, {
      'api/connectors/conduit.connector.vvpost.json': conector([{ id: 'stats', name: 'Números', method: 'GET', path: '/profiles/{username}/stats' }]),
      'api/docs/perfis.md': '# Perfis\n\n`GET /profiles/{username}` devolve o perfil e `GET /profiles/{username}/stats` os números.\n'
    })
    expect((await diffSync(join(dir, 'api'), { apply: false, sources })).pending).toEqual([])
    // A página cita como o código escreve, com a base, ou pelo embed do endpoint: também conta.
    write(dir, { 'api/docs/perfis.md': '# Perfis\n\n`GET /api/profiles/{username}/stats` resume um perfil.\n' })
    expect((await diffSync(join(dir, 'api'), { apply: false, sources })).pending).toEqual([])
    write(dir, { 'api/docs/perfis.md': '# Perfis\n\n{{> endpoint conduit.stats}}\n' })
    expect((await diffSync(join(dir, 'api'), { apply: false, sources })).pending).toEqual([])
    write(dir, { 'api/docs/perfis.md': '# Perfis\n\n{{> endpoint conduit/stats}}\n' })
    expect((await diffSync(join(dir, 'api'), { apply: false, sources })).pending).toEqual([])
    write(dir, { 'api/docs/perfis.md': '# Perfis\n\nNada sobre os números.\n' })
    expect((await diffSync(join(dir, 'api'), { apply: false, sources })).pending).toEqual([expect.objectContaining({ name: 'GET /profiles/{}/stats', action: expect.stringContaining('nenhuma página cita') })])
  })

  it('a base também sai da rota de grupo do Gin', async () => {
    const rotas = (stats: boolean) => `package articles\n\nfunc ProfileRegister(router *gin.RouterGroup) {\n\trouter.GET("/:username", ProfileRetrieve)\n${stats ? '\trouter.GET("/:username/stats", ProfileStats)\n' : ''}}\n`
    const conector = (extra: object[]) => JSON.stringify({ id: 'conduit', name: 'Conduit', version: '1.0.0', config: { baseUrl: '{{baseUrl}}' }, endpoints: [{ id: 'perfil', name: 'Perfil', method: 'GET', path: '/profiles/{username}' }, ...extra] })
    const dir = repo({
      'go.mod': 'module x\n',
      'articles/routers.go': rotas(false),
      'main.go': 'package main\n\nimport "x/articles"\n\nfunc main() {\n\tr := gin.Default()\n\tv1 := r.Group("/api")\n\tarticles.ProfileRegister(v1.Group("/profiles"))\n}\n',
      'api/connectors/conduit.connector.vvpost.json': conector([]),
      'api/docs/perfis.md': '# Perfis\n\n`GET /profiles/{username}` devolve o perfil.\n'
    })
    write(dir, { 'articles/routers.go': rotas(true) })
    expect((await diffSync(join(dir, 'api'), { apply: false, sources })).pending).toEqual([expect.objectContaining({ kind: 'route', name: 'GET /profiles/{}/stats' })])
  })

  it('a rota renomeada é trocada na página com o nome do parâmetro que ela usa', async () => {
    const dir = repo({
      'src/app.js': "app.get('/pedidos/:id', obter)\n",
      'api/docs/pedidos.md': '# Pedidos\n\n`GET /pedidos/{id}` devolve um pedido.\n'
    })
    write(dir, { 'src/app.js': "app.get('/encomendas/:id', obter)\n" })
    const r = await diffSync(join(dir, 'api'), { sources })
    expect(r.applied).toEqual([expect.objectContaining({ kind: 'route', from: 'GET /pedidos/{}', to: 'GET /encomendas/{}' })])
    expect(r.pending).toEqual([])
  })
})
