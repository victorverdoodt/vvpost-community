// O agente próprio do VVPost como agente do benchmark (--agente vvpost): o mesmo pedido e o mesmo repositório, sem o
// Claude Code como harness. `node out/main/agent.js` (src/main/agent) roda o laço com quatro ferramentas (ler, buscar,
// editar, rodar) e um portão no fim (os testes; no braço vvpost, também lint, sync e guard do VVPost). Os dois braços:
//   baseline → `--modo controle`: a documentação em OpenAPI e Markdown, só o harness próprio (o controle do 2×2);
//   vvpost   → `--modo vvpost`: o projeto do VVPost em .obk, com o mapa no prompt e o sync embutido no `editar`.
// Sem chave da Messages API na máquina, o agent.js roda pelo Claude Agent SDK com o login do Claude Code.
// A transcrição tem a forma do stream-json do Claude Code: o medir() do rodar.mjs lê as duas.
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
export const AGENTE_JS = join(RAIZ, 'out/main/agent.js')

// Os comandos de terminal que o braço do Claude Code também roda para testar e conferir (PERMITIDAS do rodar.mjs),
// sem os de leitura e busca, que aqui são as ferramentas ler e buscar.
export const BASE = ['npm test', 'npm run', 'node --test', 'git status', 'git diff', 'curl']

/** `Bash(python3:*)` → `python3`. */
export const prefixos = (permitidas = []) => permitidas.map((p) => p.match(/^Bash\((.+?):\*\)$/)?.[1]).filter(Boolean)

/**
 * Os argumentos do `node out/main/agent.js` para uma rodada.
 * @param {{ repo: string, variante: string, prompt: string, modelo?: string | null, testes: string, permitidas?: string[], tetoUsd?: number, workspace?: string, base?: string[] }} op
 */
export function argumentosAgente({ repo, variante, prompt, modelo, testes, permitidas = [], tetoUsd = 0.5, workspace = 'api', base = BASE }) {
  const vvpost = variante === 'vvpost'
  // O comando dos testes entra inteiro (ex.: `npx nx test api`), sem liberar o prefixo dele para qualquer coisa.
  const permitir = [...new Set([...base, ...prefixos(permitidas), testes, ...(vvpost ? ['vvpost'] : [])])]
  return [
    AGENTE_JS,
    '--repo', repo,
    '--modo', vvpost ? 'vvpost' : 'controle',
    '--texto', prompt,
    '--modelo', modelo ?? 'claude-haiku-5-5',
    '--esforco', process.env.BENCH_AGENTE_ESFORCO ?? 'low',
    '--max-req', process.env.BENCH_AGENTE_MAX_REQ ?? '20',
    '--teto-usd', String(tetoUsd),
    '--permitir', permitir.join(','),
    '--testes', testes,
    '--workspace', workspace
  ]
}

/** O último evento `vvpost_agente` (laço usado, portão, motivo do fim), ou null. */
export function fimAgente(linhas) {
  for (let i = linhas.length - 1; i >= 0; i--) {
    try {
      const e = JSON.parse(linhas[i])
      if (e.type === 'vvpost_agente') return e
    } catch {
      // linha cortada
    }
  }
  return null
}

/** Infraestrutura no laço pela API (sem o result do Claude Code para o ehInfra ler). */
export function infraAgente(linhas) {
  const fim = fimAgente(linhas)
  return fim?.erroInfra ? { infra: true, motivo: fim.erroInfra } : { infra: false }
}
