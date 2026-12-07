// Como cada stack RealWorld é instalada, construída e posta no ar, para o benchmark de agentes (célula RealWorld do
// v2). O que muda de máquina para máquina vem do ambiente:
//
//   RW_HURL           o hurl 8 ou mais novo (a suíte oficial usa funções JSONPath da RFC 9535). Sem ele, ambiente.mjs
//                     procura no PATH e, sem achar, baixa o 8.0.0 para o cache.
//   RW_PG             o Postgres do Express e do FastAPI, como URL sem banco. Padrão: postgresql://postgres:postgres@127.0.0.1:5432
//   RW_PG_CONTAINER   sem `psql` no PATH, o contêiner Docker do Postgres, para criar e apagar os bancos por `docker exec`.
//   RW_JAVA_HOME      um JDK 17 para o Spring (o Gradle 7.4 do projeto não roda no Java 21). Sem ele, ambiente.mjs
//                     procura JAVA_HOME e as pastas de instalação comuns e, sem achar, baixa um da Adoptium.
//   RW_DOTNET         o `dotnet` do SDK 10 para o ASP.NET. Padrão: `dotnet` no PATH.
//   RW_DOTNET_SDK     a versão do SDK 10 da máquina, quando ela é mais velha que a do global.json do projeto (10.0.403):
//                     o global.json da cópia instalada passa a pedir essa, com rollForward latestFeature. Igual nos dois
//                     braços; fica no manifesto pelo ambiente.
//   RW_PYTHON         o Python 3.10 do FastAPI (o poetry.lock de 2022 não compila no 3.11+). Padrão: `uv venv -p 3.10`.
//
// Cada stack diz: `instalar(src)` (uma vez, no cache), `construir(dir, ctx)` (na cópia do agente e na original),
// `servir(dir, ctx)` ({ cmd, args, env }) e as ferramentas de Bash que o agente pode usar nela.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const WIN = process.platform === 'win32'

// Um NuGet.Config na pasta acima do projeto (fora do que o agente vê) só com o nuget.org e sem pastas de fallback: a
// fonte local ou a pasta de fallback do Visual Studio da máquina (NU1301) não mudam o restore entre máquinas.
const NUGET_LIMPO = `<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <packageSources>
    <clear />
    <add key="nuget.org" value="https://api.nuget.org/v3/index.json" />
  </packageSources>
  <fallbackPackageFolders>
    <clear />
  </fallbackPackageFolders>
</configuration>
`
const nugetLimpo = (dir) => writeFileSync(join(dirname(dir), 'NuGet.Config'), NUGET_LIMPO)
const exe = (n) => (WIN ? `${n}.exe` : n)

/**
 * O Gin escuta em ":PORT", todas as interfaces. No Windows, cada rodada gera um app.exe num caminho novo, e o
 * Firewall abria um alerta por executável (dezenas na tela do Victor, 07/12). O binário da bancada é compilado
 * escutando só em 127.0.0.1, e o código do agente volta como estava: a troca não aparece no diff que é avaliado.
 */
export function comLoopback(arquivo, construir) {
  const antes = existsSync(arquivo) ? readFileSync(arquivo, 'utf8') : null
  const depois = antes?.replace(/\.Run\(":" \+ port\)/, '.Run("127.0.0.1:" + port)')
  if (!antes || depois === antes) return construir()
  writeFileSync(arquivo, depois)
  try {
    return construir()
  } finally {
    writeFileSync(arquivo, antes)
  }
}

export function rodar(cmd, argv, opts = {}) {
  const r = spawnSync(cmd, argv, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, shell: WIN && !/\.exe$/i.test(cmd), timeout: 20 * 60_000, ...opts })
  if (r.status !== 0) throw new Error(`${cmd} ${argv.join(' ')}: ${(r.error?.message ?? '') + (r.stderr || r.stdout || '').slice(-3000)}`)
  return r.stdout
}

export const PG = () => (process.env.RW_PG ?? 'postgresql://postgres:postgres@127.0.0.1:5432').replace(/\/$/, '')

/** Cria (ou recria) um banco no Postgres do benchmark. */
export function bancoPg(nome, { apagar = false } = {}) {
  const sqls = [`DROP DATABASE IF EXISTS ${nome} WITH (FORCE)`, ...(apagar ? [] : [`CREATE DATABASE ${nome}`])]
  for (const sql of sqls) {
    // Pelo .exe, sem shell: no Windows o shell quebraria o SQL com espaços em vários argumentos.
    if (process.env.RW_PG_CONTAINER) rodar(exe('docker'), ['exec', process.env.RW_PG_CONTAINER, 'psql', '-U', 'postgres', '-qc', sql])
    else rodar(exe('psql'), [`${PG()}/postgres`, '-qc', sql])
  }
  return `${PG()}/${nome}`
}

// O nome do jar vem da pasta do projeto (não há settings.gradle): o que não for o -plain.
const jarSpring = (dir) => {
  const libs = join(dir, 'build/libs')
  const jar = existsSync(libs) ? readdirSync(libs).find((f) => f.endsWith('.jar') && !f.endsWith('-plain.jar')) : null
  return join(libs, jar ?? 'spring-0.0.1-SNAPSHOT.jar')
}
const java = () => (process.env.RW_JAVA_HOME ? join(process.env.RW_JAVA_HOME, 'bin', exe('java')) : 'java')
const javaEnv = () => (process.env.RW_JAVA_HOME ? { JAVA_HOME: process.env.RW_JAVA_HOME } : {})
const dotnet = () => process.env.RW_DOTNET ?? 'dotnet'
const venvBin = (venv) => join(venv, WIN ? 'Scripts' : 'bin')
const venvPy = (venv) => join(venvBin(venv), exe('python'))

// Os pacotes `main` do poetry.lock, fixados como estão (o mesmo que `poetry install --only main`, sem o Poetry), mais os
// pacotes de `extras` e as dependências deles, nas versões do lock. Nome comparado como o pip compara (`_` = `-`, caixa).
const nomePy = (n) => n.toLowerCase().replace(/[-_.]+/g, '-')
export function requisitosPoetry(lock, extras = []) {
  const pacotes = lock
    .split('[[package]]')
    .slice(1)
    .map((p) => {
      const deps = p.match(/\[package\.dependencies\]\n([\s\S]*?)(?:\n\[|$)/)?.[1] ?? ''
      return {
        nome: p.match(/^name = "(.+)"$/m)?.[1],
        versao: p.match(/^version = "(.+)"$/m)?.[1],
        cat: p.match(/^category = "(.+)"$/m)?.[1],
        deps: [...deps.matchAll(/^([A-Za-z0-9_.-]+) = /gm)].map((m) => nomePy(m[1]))
      }
    })
    .filter((p) => p.nome)
  const porNome = new Map(pacotes.map((p) => [nomePy(p.nome), p]))
  const quer = new Set()
  const incluir = (n) => {
    const p = porNome.get(nomePy(n))
    if (!p || quer.has(p)) return
    quer.add(p)
    p.deps.forEach(incluir)
  }
  pacotes.filter((p) => p.cat === 'main').forEach((p) => quer.add(p))
  extras.forEach(incluir)
  return pacotes.filter((p) => quer.has(p)).map((p) => `${p.nome}==${p.versao}`)
}

// O que o `pytest` do FastAPI precisa (dev-dependencies de teste do pyproject): sem eles o agente não roda os testes do
// projeto (o addopts pede --cov, --numprocesses e --asyncio-mode).
export const TESTES_FASTAPI = ['pytest', 'pytest-cov', 'pytest-asyncio', 'pytest-env', 'pytest-xdist', 'httpx', 'asgi-lifespan']

// O addopts do projeto pede --numprocesses=auto: num PC de 28 CPUs eram 28 workers com conexões próprias, que esgotavam
// o Postgres compartilhado (max_connections 100) e derrubavam as rodadas paralelas das outras stacks. O PYTEST_ADDOPTS
// vem depois do addopts e fixa 2 workers.
export const ambienteAgenteFastapi = (ctx) => ({ DATABASE_URL: ctx.urlBanco, PYTEST_ADDOPTS: '--numprocesses=2' })

export const DEFINICOES = {
  express: {
    banco: 'postgres',
    ferramentas: ['Bash(npm:*)', 'Bash(npx:*)', 'Bash(node:*)'],
    instalar: (src) => rodar('npm', ['ci', '--no-audit', '--no-fund'], { cwd: src }),
    construir(dir, ctx) {
      rodar('npx', ['prisma', 'generate'], { cwd: dir, env: { ...process.env, ...ctx.env } })
      rodar('npx', ['prisma', 'migrate', 'deploy'], { cwd: dir, env: { ...process.env, ...ctx.env } })
      rodar('npx', ['nx', 'build', 'api', '--skip-nx-cache'], { cwd: dir, env: { ...process.env, ...ctx.env, NX_DAEMON: 'false', NX_NO_CLOUD: 'true' } })
    },
    servir: (dir, ctx) => ({ cmd: process.execPath, args: ['dist/api/main.js'], env: { ...ctx.env, PORT: String(ctx.porta), JWT_SECRET: ctx.segredo } }),
    ambiente: (ctx) => ({ DATABASE_URL: ctx.urlBanco }),
    testes: 'npx nx test api',
    comoConstruir: '`npx nx build api` (TypeScript com Prisma; o schema fica em `src/prisma/schema.prisma`)'
  },
  spring: {
    banco: 'sqlite',
    ferramentas: ['Bash(./gradlew:*)', 'Bash(gradlew:*)', 'Bash(java:*)'],
    // Caminho completo: com NoDefaultCurrentDirectoryInExePath (o Claude Code define) o cmd não acha o gradlew.bat da pasta.
    instalar: (src) => rodar(WIN ? join(src, 'gradlew.bat') : './gradlew', ['dependencies', '-q'], { cwd: src, env: { ...process.env, ...javaEnv() } }),
    construir: (dir) => rodar(WIN ? join(dir, 'gradlew.bat') : './gradlew', ['bootJar', '-x', 'test', '-q'], { cwd: dir, env: { ...process.env, ...javaEnv() } }),
    // O projeto serve na raiz; o contexto /api é o que a especificação e a suíte esperam.
    servir: (dir, ctx) => ({
      cmd: java(),
      args: ['-jar', jarSpring(dir), `--server.port=${ctx.porta}`, '--server.address=127.0.0.1', '--server.servlet.context-path=/api', `--spring.datasource.url=jdbc:sqlite:${ctx.arquivoBanco}`],
      env: { ...javaEnv(), JWT_SECRET: ctx.segredo }
    }),
    // SERVER_ADDRESS: o servidor que o agente sobe (./gradlew test com @SpringBootTest, bootRun) também fica em
    // 127.0.0.1; sem isso o Firewall do Windows perguntava pelo java.exe da bancada.
    ambiente: () => ({ ...javaEnv(), SERVER_ADDRESS: '127.0.0.1' }),
    testes: './gradlew test',
    comoConstruir: '`./gradlew bootJar -x test` (Java 17, Spring Boot 2.6, MyBatis)'
  },
  aspnet: {
    banco: 'sqlite',
    ferramentas: ['Bash(dotnet:*)'],
    instalar: (src) => {
      if (process.env.RW_DOTNET_SDK) writeFileSync(join(src, 'global.json'), `${JSON.stringify({ sdk: { version: process.env.RW_DOTNET_SDK, rollForward: 'latestFeature' } }, null, 2)}
`)
      nugetLimpo(src)
      rodar(dotnet(), ['restore', 'src/Conduit'], { cwd: src })
    },
    construir: (dir) => (nugetLimpo(dir), rodar(dotnet(), ['build', 'src/Conduit', '-c', 'Release', '-o', join(dir, '.bench/out'), '-p:TreatWarningsAsErrors=false'], { cwd: dir })),
    servir: (dir, ctx) => ({ cmd: dotnet(), args: [join(dir, '.bench/out/Conduit.dll')], env: { ASPNETCORE_URLS: `http://127.0.0.1:${ctx.porta}`, ConnectionStrings__Conduit: `Data Source=${ctx.arquivoBanco}`, Jwt__SigningKey: Buffer.from(ctx.segredo, 'hex').toString('base64') } }),
    ambiente: () => ({}),
    // A cópia do agente também ganha o NuGet.Config limpo na pasta de cima: sem ele o `dotnet test` do agente
    // (Claude Code ou o loop próprio) restaurava com a configuração da máquina e caía em NU1301.
    repositorio: (dir) => nugetLimpo(dir),
    testes: 'dotnet test',
    comoConstruir: '`dotnet build src/Conduit` (.NET 10, ASP.NET Core, EF Core)'
  },
  gin: {
    banco: 'sqlite',
    ferramentas: ['Bash(go:*)'],
    instalar: (src) => rodar('go', ['mod', 'download'], { cwd: src }),
    construir: (dir) => comLoopback(join(dir, 'hello.go'), () => rodar('go', ['build', '-o', join(dir, '.bench', exe('app')), '.'], { cwd: dir })),
    servir: (dir, ctx) => ({ cmd: join(dir, '.bench', exe('app')), args: [], env: { PORT: String(ctx.porta), DB_PATH: ctx.arquivoBanco, JWT_SECRET: ctx.segredo, GIN_MODE: 'release' } }),
    ambiente: () => ({}),
    testes: 'go test ./...',
    comoConstruir: '`go build ./...` (Go, Gin, GORM)'
  },
  fastapi: {
    banco: 'postgres',
    ferramentas: ['Bash(python:*)', 'Bash(pytest:*)', 'Bash(alembic:*)', 'Bash(uvicorn:*)'],
    // O venv fica no cache, ao lado do código, e entra no PATH do agente.
    instalar(src, cache) {
      const venv = join(cache, 'venv')
      // `.pronto-testes`: o venv de antes (sem os pacotes de teste) é refeito.
      if (existsSync(join(venv, '.pronto-testes'))) return
      rmSync(venv, { recursive: true, force: true })
      if (process.env.RW_PYTHON) rodar(process.env.RW_PYTHON, ['-m', 'venv', venv])
      else rodar('uv', ['venv', '-q', '--seed', '-p', '3.10', venv])
      const reqs = join(cache, 'requirements.txt')
      // aiosql 6.2 importa pkg_resources, que saiu do setuptools 70.
      writeFileSync(reqs, [...requisitosPoetry(readFileSync(join(src, 'poetry.lock'), 'utf8'), TESTES_FASTAPI), 'setuptools<70'].join('\n') + '\n')
      rodar(venvPy(venv), ['-m', 'pip', 'install', '-q', '-r', reqs])
      writeFileSync(join(venv, '.pronto-testes'), '')
    },
    construir(dir, ctx) {
      rodar(venvPy(ctx.venv), ['-m', 'compileall', '-q', 'app'], { cwd: dir, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } })
      rodar(venvPy(ctx.venv), ['-m', 'alembic', 'upgrade', 'head'], { cwd: dir, env: { ...process.env, ...ctx.env, SECRET_KEY: ctx.segredo } })
    },
    // --timeout-keep-alive 75: o padrão do uvicorn (5 s) fecha a conexão ociosa que o fetch do Node ainda reaproveita, e o
    // aceite e a semeadura da homologação caíam com ECONNRESET sem erro no log do app.
    servir: (dir, ctx) => ({ cmd: venvPy(ctx.venv), args: ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', String(ctx.porta), '--timeout-keep-alive', '75'], env: { ...ctx.env, SECRET_KEY: ctx.segredo, PYTHONDONTWRITEBYTECODE: '1' } }),
    ambiente: (ctx) => ({ DATABASE_URL: ctx.urlBanco }),
    caminho: (ctx) => venvBin(ctx.venv),
    // Os testes do projeto usam um Postgres de verdade (DATABASE_URL, com as migrations aplicadas): o agente ganha um
    // banco só da rodada, igual nos dois braços, apagado no fim.
    bancoDoAgente(dir, ctx) {
      rodar(venvPy(ctx.venv), ['-m', 'alembic', 'upgrade', 'head'], { cwd: dir, env: { ...process.env, ...ctx.env, SECRET_KEY: ctx.segredo } })
      return ambienteAgenteFastapi(ctx)
    },
    testes: 'pytest',
    comoConstruir: '`python -m compileall -q app` (Python 3.10, FastAPI, asyncpg; as consultas SQL ficam em `app/db/queries/sql`; o ambiente virtual já está no PATH)'
  },
  rails: {
    banco: 'sqlite',
    ferramentas: ['Bash(bundle:*)', 'Bash(bin/rails:*)', 'Bash(rails:*)', 'Bash(ruby:*)'],
    instalar(src) {
      // O Gemfile pede o Ruby 3.1.3; o app roda igual no 3.3 (o mesmo ajuste que se faz para subir localmente).
      const gemfile = join(src, 'Gemfile')
      writeFileSync(gemfile, readFileSync(gemfile, 'utf8').replace(/^ruby "[^"]+"$/m, (l) => `# ${l} (benchmark: qualquer Ruby 3)`))
      rodar('bundle', ['install', '--jobs', '4'], { cwd: src })
    },
    construir(dir, ctx) {
      for (const f of ['development.sqlite3', 'development.sqlite3-shm', 'development.sqlite3-wal']) rmSync(join(dir, 'db', f), { force: true })
      rodar('ruby', ['bin/rails', 'db:prepare'], { cwd: dir, env: { ...process.env, ...ctx.env } })
    },
    servir: (dir, ctx) => ({ cmd: 'ruby', args: ['bin/rails', 'server', '-p', String(ctx.porta), '-b', '127.0.0.1', '-P', join(ctx.base, `rails-${ctx.porta}.pid`)], env: { ...ctx.env, SECRET_KEY_BASE: ctx.segredo.repeat(2) } }),
    ambiente: () => ({ RAILS_ENV: 'development' }),
    testes: 'bin/rails test',
    comoConstruir: '`bin/rails runner "puts :ok"` (Ruby 3, Rails 7, SQLite; as gems já estão instaladas)'
  }
}

export function garantirPasta(p) {
  mkdirSync(p, { recursive: true })
  return p
}
