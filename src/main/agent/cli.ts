/**
 * `node out/main/agent.js`: o agente próprio do VVPost numa cópia de repositório, sem o Claude Code como harness.
 *
 *   node out/main/agent.js --repo <pasta> --modo controle|vvpost (--pedido <arquivo> | --texto "<pedido>")
 *     [--modelo claude-haiku-5-5] [--esforco low] [--max-req 20] [--teto-usd 0.5]
 *     [--permitir "npm test,npm run,node --test,git status,git diff"] [--testes "npm test"] [--workspace api]
 *     [--laco auto|api|sdk] [--transcricao <arquivo.jsonl>]
 *
 * `--laco auto` usa a Messages API quando há credencial dela (ANTHROPIC_API_KEY ou ANTHROPIC_AUTH_TOKEN) e, sem ela,
 * o Claude Agent SDK com o login do Claude Code (CLAUDE_BIN escolhe o executável). A transcrição tem a forma do
 * `stream-json` do Claude Code. Sai com 0 quando o agente terminou e o portão aceitou.
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { comandoValido, Sessao, type Modo } from './nucleo'
import { lacoApi } from './loop-api'

const PERMITIDOS = 'npm test,npm run,node --test,git status,git diff'

export async function principal(argv: string[]): Promise<number> {
  const { values: v } = parseArgs({
    args: argv,
    options: {
      repo: { type: 'string' },
      modo: { type: 'string', default: 'controle' },
      pedido: { type: 'string' },
      texto: { type: 'string' },
      modelo: { type: 'string', default: 'claude-haiku-5-5' },
      esforco: { type: 'string', default: 'low' },
      'max-req': { type: 'string', default: '20' },
      'teto-usd': { type: 'string', default: '0.5' },
      permitir: { type: 'string', default: PERMITIDOS },
      testes: { type: 'string' },
      workspace: { type: 'string', default: 'api' },
      cli: { type: 'string' },
      laco: { type: 'string', default: 'auto' },
      transcricao: { type: 'string' }
    }
  })
  const pedido = v.texto ?? (v.pedido ? readFileSync(v.pedido, 'utf8') : '')
  if (!v.repo || !pedido.trim() || (v.modo !== 'controle' && v.modo !== 'vvpost')) {
    process.stderr.write('uso: agent.js --repo <pasta> --modo controle|vvpost (--pedido <arquivo> | --texto "...")\n')
    return 2
  }
  if (!['low', 'medium', 'high'].includes(v.esforco!)) {
    process.stderr.write('--esforco: low, medium ou high\n')
    return 2
  }
  if (v.testes && !comandoValido(v.testes)) {
    process.stderr.write('--testes: comando inválido\n')
    return 2
  }
  const saida = v.transcricao ? resolve(v.transcricao) : null
  if (saida) writeFileSync(saida, '')
  const emitir = (e: Record<string, unknown>) => {
    const linha = JSON.stringify(e) + '\n'
    if (saida) appendFileSync(saida, linha)
    else process.stdout.write(linha)
  }
  const sessao = new Sessao({
    raiz: resolve(v.repo),
    modo: v.modo as Modo,
    permitidos: v.permitir!.split(',').map((s) => s.trim()).filter(Boolean),
    testes: v.testes ?? null,
    workspace: v.workspace,
    cli: v.cli ?? join(__dirname, 'cli.js')
  })
  await sessao.preparar()
  const op = {
    modelo: v.modelo!,
    esforco: v.esforco as 'low' | 'medium' | 'high',
    maxRequisicoes: Number(v['max-req']),
    tetoUsd: Number(v['teto-usd']),
    emitir
  }
  const chave = !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN)
  const laco = v.laco === 'auto' ? (chave ? 'api' : 'sdk') : v.laco
  const fim =
    laco === 'api'
      ? await lacoApi(sessao, pedido, op)
      : await (await import('./loop-sdk')).lacoSdk(sessao, pedido, { ...op, raiz: resolve(v.repo), executavel: process.env.CLAUDE_BIN })
  emitir({ type: 'vvpost_agente', laco, modo: v.modo, portao: sessao.eventosPortao, ...fim })
  return fim.terminou ? 0 : 1
}
