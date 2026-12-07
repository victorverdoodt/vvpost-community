// Os passos de cada rodada do agente próprio (--agente vvpost): ferramenta, erro e o começo do resultado, e o que o
// portão recusou. Para ler onde as requisições foram sem abrir a transcrição.
//   node bench/agentes/loop-passos.mjs <pasta de resultados> [filtro]
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const [pasta, filtro = ''] = process.argv.slice(2)
const dir = join(pasta, 'rodadas')
for (const nome of readdirSync(dir).filter((n) => n.startsWith('loop.') && n.includes(filtro) && !/\.infra\d+$/.test(n)).sort()) {
  const f = join(dir, nome, 'transcricao.jsonl')
  if (!existsSync(f)) continue
  console.log(`\n## ${nome}`)
  const nomes = new Map()
  let req = 0
  for (const l of readFileSync(f, 'utf8').split('\n').filter(Boolean)) {
    let e
    try {
      e = JSON.parse(l)
    } catch {
      continue
    }
    const c = Array.isArray(e.message?.content) ? e.message.content : []
    if (e.type === 'assistant') {
      req++
      for (const b of c) {
        if (b.type === 'tool_use') {
          nomes.set(b.id, b.name)
          const alvo = JSON.stringify(b.input).replace(/\s+/g, ' ').slice(0, 160)
          console.log(`${req}. ${b.name.replace(/^mcp__vv__/, '')} ${alvo}`)
        } else if (b.type === 'text' && b.text.trim()) console.log(`${req}. texto: ${b.text.trim().slice(0, 120)}`)
      }
    } else if (e.type === 'user') {
      for (const b of c) {
        if (b.type !== 'tool_result') continue
        const t = typeof b.content === 'string' ? b.content : (b.content ?? []).map((x) => x.text ?? '').join('')
        if (b.is_error || /Pendente|recusou|Nada gravado|problemas novos|erros novos|avisos novos/.test(t)) console.log(`   ${b.is_error ? 'ERRO' : 'aviso'}: ${t.replace(/\s+/g, ' ').slice(0, 300)}`)
      }
    } else if (e.type === 'vvpost_agente') {
      for (const p of e.portao ?? []) console.log(`   portão ${p.recusou ? 'recusou' : p.liberou ? 'liberou com pendência (limite de recusas)' : 'passou'}${p.motivos.length ? `: ${p.motivos.join(' | ').replace(/\s+/g, ' ').slice(0, 400)}` : ''}`)
    }
  }
}
