import { createHash, randomBytes } from 'node:crypto'
import { createWriteStream, existsSync } from 'node:fs'
import { mkdir, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { once } from 'node:events'
import { defaultUserDataDir } from '@vvpost/core/paths'
import { ArchiveError, readArchive, safeEntryPath } from '@vvpost/core/plugins/archive'
import { projectLayout } from '@vvpost/core/projects'
import { ToolError, type McpTool, type ToolContext } from './tools'

/**
 * Iniciar um projeto com arquivos de contexto pelo MCP (o chat do relay manda zip, imagem, md, html...): enviar_arquivo
 * recebe os bytes em partes (o corpo de uma mensagem do MCP para em 4 MB) e iniciar_projeto cria o projeto e o Git, grava
 * os arquivos em <projeto>/contexto/, extrai o .zip pelo leitor seguro dos pacotes de plugin e faz o commit. Nenhum tipo
 * de arquivo é recusado: são bytes; valem só os limites abaixo. O job principal abre depois com vvbuilder_iniciar_projeto.
 */

/** Por parte, decodificada: com o base64 (4/3) e o JSON-RPC em volta, uma parte de 3 MiB já passa do corpo de 4 MB. */
export const UPLOAD_PART_MAX = 3 * 1024 * 1024
export const UPLOAD_FILE_MAX = 50 * 1024 * 1024
export const UPLOAD_SESSION_MAX = 200 * 1024 * 1024
export const UPLOAD_SESSION_FILES = 200
/** Sem uso por 2 h, a sessão e os bytes dela somem (na próxima chamada de qualquer uma das duas ferramentas). */
export const UPLOAD_TTL_MS = 2 * 60 * 60_000
const UPLOAD_MAX_PARTS = 10_000
/** O .zip extraído: o mesmo leitor dos pacotes de plugin, com estes tetos. */
export const CONTEXT_ZIP_LIMITS = { maxFiles: 5000, maxBytes: 256 * 1024 * 1024 }
/** Um texto de {caminho, texto}: cabe numa mensagem do MCP de qualquer jeito. */
const TEXT_MAX = 3 * 1024 * 1024

const UPLOAD_ID = /^[0-9a-f]{32}$/
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/

interface UploadFile {
  nome: string
  /** A subpasta das partes e do arquivo montado (o nome vai só no arquivo final). */
  key: string
  total: number
  /** Parte (1..total) → tamanho e sha256 dela, para a repetida ser idempotente e a diferente ser recusada. */
  parts: Map<number, { bytes: number; sha: string }>
  sha256?: string
  bytes: number
  complete: boolean
}

interface UploadSession {
  id: string
  dir: string
  touched: number
  bytes: number
  files: Map<string, UploadFile>
  /** A próxima subpasta de arquivo: só sobe, para um arquivo descartado não deixar a chave dele para outro. */
  nextKey: number
  /** As chamadas de uma sessão em fila: duas partes que chegam juntas não montam o arquivo duas vezes. */
  queue: Promise<unknown>
}

/** Na memória do processo (o app ou o mcp.js): fechar o VVPost perde as sessões, e as pastas antigas saem na varredura. */
const sessions = new Map<string, UploadSession>()
const swept = new Set<string>()

export const uploadsDirOf = (ctx: Pick<ToolContext, 'uploadsDir'>) => ctx.uploadsDir ?? join(defaultUserDataDir(process.env), 'mcp-uploads')

/** Tira as sessões vencidas; na primeira vez por pasta, também as pastas que outro processo deixou. */
async function sweep(root: string, now = Date.now()): Promise<void> {
  for (const [id, s] of sessions) {
    if (now - s.touched > UPLOAD_TTL_MS) {
      sessions.delete(id)
      await rm(s.dir, { recursive: true, force: true }).catch(() => undefined)
    }
  }
  if (swept.has(root)) return
  swept.add(root)
  for (const name of await readdir(root).catch(() => [] as string[])) {
    if (!UPLOAD_ID.test(name) || sessions.has(name)) continue
    const info = await stat(join(root, name)).catch(() => null)
    if (info && now - info.mtimeMs > UPLOAD_TTL_MS) await rm(join(root, name), { recursive: true, force: true }).catch(() => undefined)
  }
}

/**
 * O nome do arquivo: só o basename, sem separadores, caracteres de controle nem os que o Windows recusa, e sem pontos ou
 * espaços nas pontas. O arquivo sai com esse nome na pasta de contexto, então nada dele escolhe o caminho.
 */
export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? ''
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_').replace(/^[\s.]+|[\s.]+$/g, '').slice(0, 200)
  if (!clean || /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(clean)) throw new ToolError(`nome de arquivo inválido: ${JSON.stringify(name)}`, { code: 'INVALID_ARGS', hint: 'mande o nome com a extensão, como relatorio.pdf' })
  return clean
}

const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex')

function serialized<T>(session: UploadSession, fn: () => Promise<T>): Promise<T> {
  const run = session.queue.then(fn, fn)
  session.queue = run.catch(() => undefined)
  return run
}

/** Junta as partes em ordem no arquivo final e confere o sha256, se veio; as partes saem do disco. */
async function assemble(session: UploadSession, file: UploadFile): Promise<void> {
  const partsDir = join(session.dir, 'partes', file.key)
  const target = join(session.dir, 'arquivos', file.key, file.nome)
  await mkdir(dirname(target), { recursive: true })
  const hash = createHash('sha256')
  const out = createWriteStream(target, { flags: 'w' })
  const closed = new Promise<void>((done, fail) => {
    out.on('finish', done)
    out.on('error', fail)
  })
  try {
    // Uma parte por vez (até 3 MiB cada): a memória fica no tamanho da parte, não do arquivo.
    for (let n = 1; n <= file.total; n++) {
      const chunk = await readFile(join(partsDir, String(n)))
      hash.update(chunk)
      if (!out.write(chunk)) await once(out, 'drain')
    }
  } finally {
    out.end()
  }
  await closed
  await rm(partsDir, { recursive: true, force: true })
  const digest = hash.digest('hex')
  if (file.sha256 && file.sha256 !== digest) {
    // O arquivo não confere: sai inteiro, para o chat mandar de novo do começo (sem misturar partes velhas e novas).
    session.files.delete(file.nome)
    session.bytes -= file.bytes
    await rm(join(session.dir, 'arquivos', file.key), { recursive: true, force: true })
    throw new ToolError(`${file.nome}: o sha256 não confere (veio ${file.sha256}, o montado é ${digest}); o arquivo foi descartado`, {
      code: 'SHA_MISMATCH',
      hint: 'mande o arquivo de novo, da parte 1, na mesma sessão de upload'
    })
  }
  file.complete = true
}

/** O caminho do arquivo montado de uma sessão, para o iniciar_projeto; erro claro quando falta ou não terminou. */
export function uploadedFiles(id: string, nome?: string): { nome: string; path: string; bytes: number }[] {
  const session = UPLOAD_ID.test(id) ? sessions.get(id) : undefined
  if (!session) throw new ToolError(`upload ${id} não existe ou expirou (2 h sem uso)`, { code: 'NOT_FOUND', hint: 'mande os arquivos de novo com enviar_arquivo (sem upload, para abrir outra sessão)' })
  session.touched = Date.now()
  const files = nome === undefined ? [...session.files.values()] : [session.files.get(sanitizeFileName(nome))].filter((f): f is UploadFile => !!f)
  if (!files.length) throw new ToolError(nome === undefined ? `upload ${id} não tem arquivos` : `upload ${id} não tem o arquivo ${nome}`, { code: 'NOT_FOUND', hint: `arquivos da sessão: ${[...session.files.keys()].join(', ') || 'nenhum'}` })
  const pending = files.filter((f) => !f.complete)
  if (pending.length) {
    throw new ToolError(`ainda faltam partes de ${pending.map((f) => `${f.nome} (${f.parts.size}/${f.total})`).join(', ')}`, { code: 'INCOMPLETE', hint: 'mande as partes que faltam com enviar_arquivo antes' })
  }
  return files.map((f) => ({ nome: f.nome, path: join(session.dir, 'arquivos', f.key, f.nome), bytes: f.bytes }))
}

const writesBlocked = (ctx: ToolContext) => {
  if (ctx.readOnly || ctx.noWrite) throw new ToolError('a edição está desligada neste servidor MCP', { code: 'BLOCKED' })
}

export const sendFile: McpTool = {
  name: 'enviar_arquivo',
  title: 'Enviar um arquivo em partes',
  description:
    'Recebe um arquivo em partes base64. Qualquer tipo, para o iniciar_projeto: a primeira parte sem upload abre a sessão; as outras vão com o id, em qualquer ordem. ' +
    'Até 3 MiB por parte (use ~2 MiB), 50 MiB por arquivo, 200 MiB e 200 arquivos por sessão, que expira em 2 h sem uso.',
  inputSchema: {
    type: 'object',
    required: ['nome', 'base64', 'parte', 'total_partes'],
    additionalProperties: false,
    properties: {
      upload: { type: 'string' },
      nome: { type: 'string', minLength: 1 },
      base64: { type: 'string' },
      parte: { type: 'integer', minimum: 1 },
      total_partes: { type: 'integer', minimum: 1, maximum: UPLOAD_MAX_PARTS },
      sha256: { type: 'string', pattern: '^[0-9a-fA-F]{64}$' }
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  async call(args, ctx) {
    writesBlocked(ctx)
    const root = uploadsDirOf(ctx)
    await sweep(root)
    const nome = sanitizeFileName(String(args['nome']))
    const parte = Number(args['parte'])
    const total = Number(args['total_partes'])
    if (parte > total) throw new ToolError(`parte ${parte} passa de total_partes (${total})`, { code: 'INVALID_ARGS', hint: 'as partes vão de 1 a total_partes' })
    const encoded = String(args['base64']).replace(/\s+/g, '')
    if (encoded.length % 4 !== 0 || !BASE64.test(encoded)) throw new ToolError('base64 inválido', { code: 'INVALID_ARGS', hint: 'base64 padrão (A-Z, a-z, 0-9, + e /, com = no fim), sem o prefixo data:' })
    if (encoded.length > Math.ceil(UPLOAD_PART_MAX / 3) * 4) throw new ToolError(`a parte passa de 3 MiB decodificada`, { code: 'TOO_LARGE', hint: 'divida em partes de ~2 MiB' })
    const data = Buffer.from(encoded, 'base64')
    if (data.length > UPLOAD_PART_MAX) throw new ToolError(`a parte passa de 3 MiB decodificada`, { code: 'TOO_LARGE', hint: 'divida em partes de ~2 MiB' })
    const wantedSha = typeof args['sha256'] === 'string' ? args['sha256'].toLowerCase() : undefined

    let session: UploadSession
    if (typeof args['upload'] === 'string' && args['upload'] !== '') {
      const found = UPLOAD_ID.test(args['upload']) ? sessions.get(args['upload']) : undefined
      if (!found) throw new ToolError(`upload ${args['upload']} não existe ou expirou (2 h sem uso)`, { code: 'NOT_FOUND', hint: 'mande a parte sem upload para abrir outra sessão, e reenvie os arquivos nela' })
      session = found
    } else {
      const id = randomBytes(16).toString('hex')
      session = { id, dir: join(root, id), touched: Date.now(), bytes: 0, files: new Map(), nextKey: 1, queue: Promise.resolve() }
      await mkdir(session.dir, { recursive: true })
      sessions.set(id, session)
    }
    session.touched = Date.now()
    return serialized(session, async () => {
      let file = session.files.get(nome)
      if (!file) {
        if (session.files.size >= UPLOAD_SESSION_FILES) throw new ToolError(`a sessão de upload já tem ${UPLOAD_SESSION_FILES} arquivos`, { code: 'TOO_LARGE', hint: 'abra outra sessão (sem upload) para o resto' })
        file = { nome, key: String(session.nextKey++), total, parts: new Map(), bytes: 0, complete: false }
        session.files.set(nome, file)
      }
      if (file.total !== total) {
        throw new ToolError(`${nome}: total_partes ${total} não bate com o ${file.total} das partes anteriores`, { code: 'INVALID_ARGS', hint: `mande total_partes: ${file.total}, ou outro nome para começar outro arquivo` })
      }
      if (wantedSha) {
        if (file.sha256 && file.sha256 !== wantedSha) throw new ToolError(`${nome}: sha256 diferente do que veio antes`, { code: 'INVALID_ARGS', hint: 'o sha256 é do arquivo inteiro, o mesmo em toda parte' })
        if (!file.complete) file.sha256 = wantedSha
      }
      const digest = sha256(data)
      const seen = file.parts.get(parte)
      if (seen) {
        // Repetida: a mesma parte de novo não muda nada; outra com o mesmo número é engano do chat, e fica a primeira.
        if (seen.sha !== digest) throw new ToolError(`${nome}: a parte ${parte} já chegou com outro conteúdo`, { code: 'CONFLICT', hint: 'mande cada parte uma vez; para trocar o arquivo, use outro nome ou outra sessão' })
      } else {
        if (file.bytes + data.length > UPLOAD_FILE_MAX) throw new ToolError(`${nome} passa de 50 MiB`, { code: 'TOO_LARGE' })
        if (session.bytes + data.length > UPLOAD_SESSION_MAX) throw new ToolError('a sessão de upload passa de 200 MiB', { code: 'TOO_LARGE', hint: 'abra outra sessão (sem upload) para o resto' })
        const partsDir = join(session.dir, 'partes', file.key)
        await mkdir(partsDir, { recursive: true })
        await writeFile(join(partsDir, String(parte)), data)
        file.parts.set(parte, { bytes: data.length, sha: digest })
        file.bytes += data.length
        session.bytes += data.length
        if (file.parts.size === file.total) await assemble(session, file)
      }
      const missing = file.complete ? [] : Array.from({ length: file.total }, (_, i) => i + 1).filter((n) => !file.parts.has(n))
      return {
        upload: session.id,
        nome,
        recebidas: file.parts.size,
        total_partes: file.total,
        completo: file.complete,
        bytes: file.bytes,
        ...(missing.length && { faltam: missing.slice(0, 20) })
      }
    })
  }
}

/** Um caminho relativo da pasta de contexto (ou de um texto): com "/", sem absoluto, "..", NUL nem trecho vazio. */
export function contextPath(path: string, what: string): string {
  let safe: string | null
  try {
    safe = safeEntryPath(path)
  } catch (err) {
    throw new ToolError(`${what}: ${(err as Error).message}`, { code: 'INVALID_ARGS', hint: 'um caminho relativo, como contexto ou docs/briefing.md' })
  }
  if (!safe) throw new ToolError(`${what} vazio`, { code: 'INVALID_ARGS' })
  if (hasGitSegment(safe)) throw new ToolError(`${what}: ${path} passa por uma pasta .git`, { code: 'INVALID_ARGS', hint: 'o contexto não entra no Git do projeto nem cria outro Git dentro dele' })
  return safe
}

/** Um trecho .git (em qualquer caixa): gravar ali mexeria no Git do projeto ou criaria um repositório dentro dele. */
export const hasGitSegment = (rel: string) => rel.split('/').some((part) => part.toLowerCase() === '.git')

interface PlannedFile {
  /** Relativo à pasta de contexto, com "/". */
  rel: string
  data?: Buffer
  from?: string
}

const zipFolder = (nome: string) => nome.replace(/\.zip$/i, '').replace(/^[\s.]+|[\s.]+$/g, '') || 'zip'
const isZip = (buf: Buffer) => buf.length >= 4 && (buf.readUInt32LE(0) === 0x04034b50 || buf.readUInt32LE(0) === 0x06054b50)

export const startProject: McpTool = {
  name: 'iniciar_projeto',
  title: 'Iniciar um projeto com arquivos de contexto',
  description:
    'Projeto com Git e arquivos de contexto, num commit. Cria o projeto (ou usa o de mesmo nome), grava os arquivos em <projeto>/contexto/ (.zip extraído numa subpasta; nada sobrescreve) e faz o commit. ' +
    'Depois: vvbuilder_iniciar_projeto { projeto, texto }.',
  inputSchema: {
    type: 'object',
    required: ['nome'],
    additionalProperties: false,
    properties: {
      nome: { type: 'string', minLength: 1 },
      descricao: { type: 'string' },
      arquivos: {
        type: 'array',
        maxItems: 500,
        description: '{upload, nome?} (sem nome: a sessão toda) ou {caminho, texto}',
        items: { type: 'object', additionalProperties: false, properties: { upload: { type: 'string' }, nome: { type: 'string' }, caminho: { type: 'string' }, texto: { type: 'string' } } }
      },
      pasta_contexto: { type: 'string' },
      extrair_zip: { type: 'boolean' },
      git: { type: 'string', description: 'novo (padrão), raiz ou dono/nome' }
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  async call(args, ctx) {
    writesBlocked(ctx)
    await sweep(uploadsDirOf(ctx))
    const name = String(args['nome']).trim()
    if (!name) throw new ToolError('nome vazio', { code: 'INVALID_ARGS' })
    const pasta = contextPath(typeof args['pasta_contexto'] === 'string' && args['pasta_contexto'].trim() ? args['pasta_contexto'].trim() : 'contexto', 'pasta_contexto')
    const unzip = args['extrair_zip'] !== false
    const gitMode = typeof args['git'] === 'string' && args['git'].trim() ? args['git'].trim() : 'novo'
    const description = typeof args['descricao'] === 'string' && args['descricao'].trim() ? args['descricao'].trim() : undefined

    // O que vai ser gravado, conferido inteiro antes de tocar no disco: um arquivo ruim não deixa metade gravada.
    const plan: PlannedFile[] = []
    // Um teto só para o pedido inteiro: vários .zip (ou o mesmo citado de novo) não somam mais que um.
    const budget = { files: CONTEXT_ZIP_LIMITS.maxFiles, bytes: CONTEXT_ZIP_LIMITS.maxBytes }
    const usedUploads = new Set<string>()
    let skippedGit = 0
    for (const [i, item] of ((args['arquivos'] as Record<string, unknown>[] | undefined) ?? []).entries()) {
      const where = `arquivos[${i}]`
      if (typeof item['upload'] === 'string') {
        if (item['caminho'] !== undefined || item['texto'] !== undefined) throw new ToolError(`${where}: use {upload, nome?} ou {caminho, texto}, não os dois`, { code: 'INVALID_ARGS' })
        for (const f of uploadedFiles(item['upload'], typeof item['nome'] === 'string' ? item['nome'] : undefined)) {
          if (usedUploads.has(f.path)) throw new ToolError(`${where}: ${f.nome} já está nos arquivos deste pedido`, { code: 'CONFLICT', hint: 'cite cada arquivo do upload uma vez' })
          usedUploads.add(f.path)
          if (unzip && /\.zip$/i.test(f.nome)) {
            const buf = await readFile(f.path)
            if (!isZip(buf)) throw new ToolError(`${f.nome} não é um .zip (o conteúdo não começa como um)`, { code: 'INVALID_ARGS', hint: 'extrair_zip: false grava o arquivo como veio' })
            let entries
            try {
              entries = readArchive(buf, { maxFiles: budget.files, maxBytes: budget.bytes })
            } catch (err) {
              if (err instanceof ArchiveError) {
                throw new ToolError(`${f.nome}: ${err.message}`, {
                  code: 'UNSAFE_ARCHIVE',
                  hint: `nada foi gravado; os .zip de um pedido somam no máximo ${CONTEXT_ZIP_LIMITS.maxFiles} arquivos e ${CONTEXT_ZIP_LIMITS.maxBytes / 1024 / 1024} MiB extraídos; extrair_zip: false grava o .zip sem extrair`
                })
              }
              throw err
            }
            const folder = zipFolder(f.nome)
            for (const e of entries) {
              budget.files--
              budget.bytes -= e.data.length
              // A pasta .git de um projeto zipado fica de fora: viraria um repositório dentro do projeto, com a config dele.
              if (hasGitSegment(e.path)) skippedGit++
              else plan.push({ rel: `${folder}/${e.path}`, data: e.data })
            }
          } else {
            if (hasGitSegment(f.nome)) throw new ToolError(`${where}: ${f.nome} não pode ser gravado no contexto`, { code: 'INVALID_ARGS' })
            plan.push({ rel: f.nome, from: f.path })
          }
        }
      } else if (typeof item['caminho'] === 'string' && typeof item['texto'] === 'string') {
        if (Buffer.byteLength(item['texto']) > TEXT_MAX) throw new ToolError(`${where}: o texto passa de 3 MiB`, { code: 'TOO_LARGE', hint: 'mande como arquivo, pelo enviar_arquivo' })
        plan.push({ rel: contextPath(item['caminho'], `${where}.caminho`), data: Buffer.from(item['texto'], 'utf8') })
      } else throw new ToolError(`${where}: use {upload, nome?} ou {caminho, texto}`, { code: 'INVALID_ARGS' })
    }
    if (plan.length > CONTEXT_ZIP_LIMITS.maxFiles * 2) throw new ToolError(`arquivos demais de uma vez (${plan.length})`, { code: 'TOO_LARGE' })
    const seen = new Map<string, string>()
    for (const p of plan) {
      const key = p.rel.toLowerCase()
      if (seen.has(key)) throw new ToolError(`${p.rel} aparece duas vezes nos arquivos`, { code: 'CONFLICT', hint: 'cada arquivo vai num caminho só' })
      seen.set(key, p.rel)
    }

    // O projeto: o que já existe com esse nome, ou um novo, como o create_project (git "novo": Git próprio na pasta dele).
    const root = projectLayout(ctx.workspaceDir).root
    const [{ slug }, gitOps, projectGit] = await Promise.all([import('../importers/postman'), import('../workspace/project-git-op'), import('../workspace/project-git')])
    const id = slug(name)
    const existed = !!projectLayout(root).projects.find((p) => p.id === id)
    try {
      if (!existed) {
        if (gitMode === 'raiz') await (await import('../workspace/projects')).createProject(root, name, description)
        else await gitOps.newProject(root, { name, ...(description && { description }), git: gitMode })
      }
    } catch (err) {
      throw new ToolError((err as Error).message, { code: 'VALIDATION', hint: 'list_projects mostra os projetos e as pastas que já existem' })
    }
    const project = projectLayout(root).projects.find((p) => p.id === id)
    if (!project) throw new ToolError(`o projeto ${name} não apareceu no workspace depois de criado`, { code: 'INTERNAL' })
    const { isRepository } = await import('../workspace/git')
    let repo = projectGit.projectGitDir(root, id)
    // Projeto que já existia sem Git, com git "novo": ganha o Git próprio agora (o commit é parte do pedido).
    if (existed && gitMode === 'novo' && !project.git && !(await isRepository(repo))) {
      await projectGit.initProjectGit(root, id)
      repo = projectGit.projectGitDir(root, id)
    }
    // Os arquivos vão para o repositório do projeto (é nele que o job trabalha): com o Git na pasta do projeto (o padrão),
    // <projeto>/contexto; com o Git numa subpasta (git.pasta), dentro dela.
    const projectDir = join(root, project.folder)
    const base = repo.startsWith(projectDir + sep) || repo === projectDir ? repo : projectDir
    const contextDir = resolve(base, ...pasta.split('/'))
    const firstTime = !existsSync(contextDir) || !(await readdir(contextDir)).length

    const targets = plan.map((p) => ({ ...p, target: resolve(contextDir, ...p.rel.split('/')) }))
    for (const t of targets) {
      if (!t.target.startsWith(contextDir + sep)) throw new ToolError(`caminho fora da pasta de contexto: ${t.rel}`, { code: 'INVALID_ARGS' })
      if (existsSync(t.target)) throw new ToolError(`${relPath(repo, t.target)} já existe: nada foi gravado`, { code: 'CONFLICT', hint: 'mande com outro nome ou outra pasta_contexto (nada sobrescreve)' })
    }
    const realBase = await realpath(base)
    const inside = (real: string) => real === realBase || real.startsWith(realBase + sep)
    // Um link no caminho (contexto apontando para fora) não leva a gravação para fora do projeto: confere a pasta que já
    // existe antes de criar as que faltam (o mkdir seguiria o link) e a pasta inteira depois, tudo antes do primeiro byte.
    for (const t of targets) {
      let existing = dirname(t.target)
      while (!existsSync(existing) && dirname(existing) !== existing) existing = dirname(existing)
      if (!inside(await realpath(existing))) throw new ToolError(`caminho fora do projeto: ${t.rel}: nada foi gravado`, { code: 'INVALID_ARGS' })
      await mkdir(dirname(t.target), { recursive: true })
      if (!inside(await realpath(dirname(t.target)))) throw new ToolError(`caminho fora do projeto: ${t.rel}: nada foi gravado`, { code: 'INVALID_ARGS' })
    }
    const written: string[] = []
    try {
      for (const t of targets) {
        await writeFile(t.target, t.data ?? (await readFile(t.from!)), { flag: 'wx' })
        written.push(t.target)
      }
    } catch (err) {
      // Meio gravado não fica: o que entrou sai, e o erro diz que nada ficou.
      await Promise.all(written.map((w) => rm(w, { force: true }).catch(() => undefined)))
      const code = (err as NodeJS.ErrnoException).code
      throw new ToolError(`não deu para gravar os arquivos de contexto (${code ?? (err as Error).message}): nada foi gravado`, {
        code: code === 'EEXIST' ? 'CONFLICT' : 'INTERNAL',
        hint: code === 'EEXIST' ? 'mande com outro nome ou outra pasta_contexto (nada sobrescreve)' : 'confira a pasta do projeto e tente de novo'
      })
    }
    const arquivos = written.map((w) => relPath(repo, w)).sort()
    const pastaRel = relPath(repo, contextDir)
    let commit: string | null = null
    let note: string | undefined
    if (await isRepository(repo)) {
      const message = firstTime ? 'Contexto inicial do projeto' : `Contexto: ${arquivos.length} arquivos`
      const done = arquivos.length ? await projectGit.commitProjectGit(root, id, message, { paths: [pastaRel] }) : null
      commit = done?.committed ? done.head : null
    } else note = 'o projeto não tem Git (git "raiz" num workspace sem Git): os arquivos foram gravados sem commit'
    const call = { projeto: id, texto: '<o pedido>' }
    return {
      projeto: id,
      ...(existed && { existia: true }),
      pasta: pastaRel,
      arquivos,
      commit,
      ...(note && { nota: note }),
      ...(skippedGit && { ignorados: `${skippedGit} arquivos de pastas .git dos .zip ficaram de fora` }),
      proximo: `abra o job principal com vvbuilder_iniciar_projeto ${JSON.stringify(call)} (pelo relay: executar { acao: "vvbuilder_iniciar_projeto", argumentos: ${JSON.stringify(call)} })`
    }
  }
}

const relPath = (from: string, to: string) => relative(from, to).split(sep).join('/') || '.'

export const CONTEXT_TOOLS: readonly McpTool[] = [sendFile, startProject]
