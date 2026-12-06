// As ferramentas que a célula RealWorld exige e que costumam faltar ou estar na versão errada: o hurl 8+ (a suíte
// oficial usa funções JSONPath da RFC 9535) e um JDK 17 para o Spring (o Gradle 7.4 do projeto não roda no Java 21).
// Antes de rodar, cada uma é procurada (variável de ambiente, PATH, pastas de instalação comuns) e, sem ela, baixada
// para o cache do benchmark. O caminho achado vai para RW_HURL e RW_JAVA_HOME, que stacks.mjs e app.mjs já leem.
// Sem conseguir, para com uma mensagem que diz o que falta e como apontar à mão.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const WIN = process.platform === 'win32'
const exe = (n) => (WIN ? `${n}.exe` : n)
export const HURL_VERSAO = '8.0.0'

function saida(cmd, argv) {
  const r = spawnSync(cmd, argv, { encoding: 'utf8', timeout: 60_000, shell: false })
  return r.status === 0 || r.stdout || r.stderr ? `${r.stdout ?? ''}${r.stderr ?? ''}` : null
}

/** A versão principal do hurl em `cmd` (`hurl 8.0.0 (...)`), ou null. */
export function versaoHurl(cmd) {
  const m = saida(cmd, ['--version'])?.match(/hurl (\d+)\.(\d+)\.(\d+)/)
  return m ? Number(m[1]) : null
}

/** A versão principal do Java em `javaHome` (ou do PATH): `version "17.0.9"` dá 17, `"1.8.0"` dá 8. */
export function versaoJava(javaHome) {
  const java = javaHome ? join(javaHome, 'bin', exe('java')) : 'java'
  if (javaHome && !existsSync(java)) return null
  const m = saida(java, ['-version'])?.match(/version "(\d+)(?:\.(\d+))?/)
  if (!m) return null
  return m[1] === '1' ? Number(m[2]) : Number(m[1])
}

async function baixar(url, destino) {
  const r = await fetch(url, { redirect: 'follow' })
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`)
  writeFileSync(destino, Buffer.from(await r.arrayBuffer()))
}

// O `tar` do Windows 10+ (bsdtar) também abre .zip. Pelo caminho do System32: com o Git Bash no PATH, `tar` é o GNU tar,
// que lê "C:\..." como host remoto e não abre .zip.
function tarDoSistema() {
  return WIN ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar'
}

function extrair(arquivo, pasta) {
  mkdirSync(pasta, { recursive: true })
  const r = spawnSync(tarDoSistema(), ['-xf', arquivo, '-C', pasta], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`tar -xf ${arquivo}: ${r.stderr || r.error?.message}`)
}

function achar(pasta, nome, fundo = 4) {
  if (!existsSync(pasta) || fundo < 0) return null
  for (const e of readdirSync(pasta, { withFileTypes: true })) {
    const p = join(pasta, e.name)
    if (e.isFile() && e.name === nome) return p
    if (e.isDirectory()) {
      const r = achar(p, nome, fundo - 1)
      if (r) return r
    }
  }
  return null
}

const ARQ = process.arch === 'arm64' ? 'aarch64' : 'x86_64'

/** O hurl 8+: RW_HURL, o do PATH, o do cache ou baixado do release oficial. */
export async function garantirHurl(cache) {
  const tentar = [process.env.RW_HURL, 'hurl', achar(join(cache, 'ferramentas', `hurl-${HURL_VERSAO}`), exe('hurl'))].filter(Boolean)
  for (const cmd of tentar) if ((versaoHurl(cmd) ?? 0) >= 8) return (process.env.RW_HURL = cmd)
  const alvo = WIN ? `hurl-${HURL_VERSAO}-x86_64-pc-windows-msvc.zip` : process.platform === 'darwin' ? `hurl-${HURL_VERSAO}-${ARQ}-apple-darwin.tar.gz` : `hurl-${HURL_VERSAO}-${ARQ}-unknown-linux-gnu.tar.gz`
  const pasta = join(cache, 'ferramentas', `hurl-${HURL_VERSAO}`)
  try {
    rmSync(pasta, { recursive: true, force: true })
    mkdirSync(pasta, { recursive: true })
    const arquivo = join(pasta, alvo)
    console.log(`baixando o hurl ${HURL_VERSAO} para ${pasta}`)
    await baixar(`https://github.com/Orange-OpenSource/hurl/releases/download/${HURL_VERSAO}/${alvo}`, arquivo)
    extrair(arquivo, pasta)
    const cmd = achar(pasta, exe('hurl'))
    if (cmd && (versaoHurl(cmd) ?? 0) >= 8) return (process.env.RW_HURL = cmd)
    throw new Error('o hurl baixado não respondeu a --version')
  } catch (e) {
    const achados = tentar.map((c) => `${c}: ${versaoHurl(c) ?? 'não roda'}`).join(', ')
    throw new Error(`a célula RealWorld precisa do hurl 8 ou mais novo (achei ${achados}) e o download falhou: ${e.message}. Instale o hurl ${HURL_VERSAO} e aponte RW_HURL para o executável.`)
  }
}

// Onde um JDK 17 costuma estar instalado.
function jdksInstalados() {
  const raizes = WIN
    ? ['C:\\Program Files\\Eclipse Adoptium', 'C:\\Program Files\\Java', 'C:\\Program Files\\Microsoft', 'C:\\Program Files\\Zulu', 'C:\\Program Files\\Amazon Corretto', join(process.env.USERPROFILE ?? '', '.jdks')]
    : ['/usr/lib/jvm', '/Library/Java/JavaVirtualMachines', join(process.env.HOME ?? '', '.sdkman/candidates/java'), join(process.env.HOME ?? '', '.jdks')]
  const out = []
  for (const r of raizes) {
    if (!existsSync(r)) continue
    for (const e of readdirSync(r)) if (/17/.test(e)) out.push(process.platform === 'darwin' ? join(r, e, 'Contents/Home') : join(r, e))
  }
  return out
}

/** Um JDK 17 para o Spring: RW_JAVA_HOME, JAVA_HOME, as pastas comuns, o do cache ou baixado da Adoptium. */
export async function garantirJdk17(cache) {
  const noCache = join(cache, 'ferramentas', 'jdk-17')
  const daCache = () => {
    const java = achar(noCache, exe('java'), 5)
    return java ? join(java, '..', '..') : null
  }
  const tentar = [process.env.RW_JAVA_HOME, process.env.JAVA_HOME, ...jdksInstalados(), daCache()].filter(Boolean)
  for (const home of tentar) if (versaoJava(home) === 17) return (process.env.RW_JAVA_HOME = home)
  const os = WIN ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux'
  const arq = process.arch === 'arm64' ? 'aarch64' : 'x64'
  try {
    rmSync(noCache, { recursive: true, force: true })
    mkdirSync(noCache, { recursive: true })
    const arquivo = join(noCache, WIN ? 'jdk.zip' : 'jdk.tar.gz')
    console.log(`baixando um JDK 17 (Adoptium) para ${noCache}`)
    await baixar(`https://api.adoptium.net/v3/binary/latest/17/ga/${os}/${arq}/jdk/hotspot/normal/eclipse`, arquivo)
    extrair(arquivo, noCache)
    const home = daCache()
    if (home && versaoJava(home) === 17) return (process.env.RW_JAVA_HOME = home)
    throw new Error('o JDK baixado não é o 17')
  } catch (e) {
    throw new Error(`o Spring da célula RealWorld precisa de um JDK 17 (o Gradle 7.4 não roda no Java 21) e não achei nenhum, nem consegui baixar: ${e.message}. Instale um JDK 17 e aponte RW_JAVA_HOME para a pasta dele.`)
  }
}

/** Confere e, se faltar, baixa o que as stacks pedidas precisam. Devolve o que vai ser usado, para o log. */
export async function garantirAmbiente(stacks, cache) {
  const usado = { hurl: await garantirHurl(cache) }
  if (stacks.includes('spring')) usado.java17 = await garantirJdk17(cache)
  return usado
}
