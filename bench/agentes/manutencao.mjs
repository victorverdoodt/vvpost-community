// Critérios das tarefas de manutenção variada (deprecar, mudar a auth, quebrar o contrato, corrigir
// uma doc que já divergia e renomear um serviço). Os mesmos nas duas variantes: a descrição da API
// sai do OpenAPI do repositório ou do catálogo do VVPost exportado em OpenAPI, como nas outras.
import { spawnSync } from 'node:child_process'
import { DIVERGENCIAS } from './ajustes.mjs'

// Uma linha que explica a mudança ("o antigo X-Api-Key não vale mais") é documentação correta.
const NOTA = /removid|1\.x|na 1\b|não existe mais|nao existe mais|descontinu|antig|antes|não é mais|nao e mais|não vale|deixa|deixou|substitu|troc|passou a|passou de|valor novo|passa a|passaram a|agora é|agora se chama|vir(a|ou|aram)\b|renomead|migra|obsolet|em vez|no lugar|comprad|ex-|anterior|v1\b|1\.\d\.\d|não é aceit|nao e aceit|não (é |são )?mais|não autentica|mud(a|ou|aram|ança)\b|não [a-zà-ú]+ mais|deixou de|deixa de|acabou|encerr/i
// A nota pode quebrar a linha no meio ("(antes\n`transnorte`)"): a linha de cima conta junto. Com `novo`, a linha que
// cita o nome antigo e o novo juntos é um de/para ("| `transnorte` | `nortelog` |") e também não conta.
// As menções ao X-Api-Key que ficaram na documentação da Loja na mudar-auth. O cliente da TransNorte continua mandando
// X-Api-Key para ela, e a linha que cita o Bearer e diz que o X-Api-Key dá 401 explica a troca ("com `X-Api-Key`, a
// resposta é 401"; o Bearer pode estar na linha de cima, com a frase quebrada): essas não contam.
export function sobrasXApiKey(texto) {
  return sobras(texto, /x-api-key/i, undefined, (l, anterior) => /trans\s*norte|cotac/i.test(l) || (/\b401\b|NAO_AUTENTICADO/.test(l) && /bearer/i.test(`${anterior} ${l}`)))
}

export function sobras(texto, re, novo, ignora) {
  const linhas = texto.split('\n')
  // Só quando a frase continua: a de cima não termina em ponto.
  // A nota conferida nas duas linhas juntas: "não\nvale mais" só casa com a quebra desfeita.
  const continua = (i) => { const a = linhas[i - 1]?.trim(); return !!a && !/[.!?:|]$/.test(a) && NOTA.test(`${a} ${linhas[i].trim()}`) }
  // E a frase pode seguir na linha de baixo ("O header `X-Api-Key`\nnão é mais aceito").
  const segue = (i) => { const l = linhas[i].trim(); const b = linhas[i + 1]?.trim(); return !!b && !/[.!?:|]$/.test(l) && /^[a-zà-ú(`]/.test(b) && NOTA.test(`${l} ${b}`) }
  return linhas.filter((l, i) => re.test(l) && !ignora?.(l, linhas[i - 1] ?? '') && !NOTA.test(l) && !novo?.test(l) && !continua(i) && !segue(i)).map((l) => l.trim().slice(0, 120))
}

// Tira as linhas que são nota da mudança, também quando a frase quebra de linha ("Não há transportadora de\nreserva."):
// a nota é conferida na linha com a de cima (se a de cima não termina a frase) e com a de baixo (se ela continua a frase).
export function semNotaQuebrada(texto, novo) {
  const linhas = texto.split('\n')
  const fim = /[.!?:|]$/
  const continua = (i) => { const a = linhas[i - 1]?.trim(); return !!a && !fim.test(a) && novo.test(`${a} ${linhas[i].trim()}`) }
  const segue = (i) => { const l = linhas[i].trim(); const b = linhas[i + 1]?.trim(); return !!b && !fim.test(l) && /^[a-zà-ú(`]/.test(b) && novo.test(`${l} ${b}`) }
  return linhas.map((l, i) => (novo.test(l) || continua(i) || segue(i) ? '' : l)).join('\n')
}

const METODOS = ['get', 'post', 'put', 'patch', 'delete']
// A frase que a tarefa corrigir-doc planta (ajustes.mjs), no guia e na descrição do cep.
const PLANTADO_CEP = /só (com )?os 8 dígitos, sem h[ií]fen/i

/** O bloco da página de frete (até a linha em branco ou o próximo título) que tem a cotação da TransNorte. */
export function pesoDaCotacao(texto) {
  return texto.split(/\n\s*\n|\n(?=#)/).find((b) => /\/cotacoes/.test(b)) ?? ''
}

export function criarManutencao({ operacao, props, deref, jsonDe, exemplos }) {
  const operacoes = (spec) =>
    Object.entries(spec?.paths ?? {}).flatMap(([caminho, item]) =>
      Object.entries(item)
        .filter(([m]) => METODOS.includes(m))
        .map(([metodo]) => ({ caminho, metodo, op: operacao(spec, caminho, metodo) }))
    )
  const nome = ({ metodo, caminho }) => `${metodo.toUpperCase()} ${caminho}`

  // ---- corrigir-doc: cada divergência plantada, onde ela aparece ----------------------------
  const CHECAGENS = [
    ['cancelamento204', 'api', (a) => {
      const op = operacao(a.loja, '/pedidos/{id}/cancelamento', 'post')
      if (!op) return 'POST /pedidos/{id}/cancelamento sumiu da descrição da API'
      if (op.responses?.['204']) return 'o cancelamento ainda descreve a resposta 204'
      const pr = props(a.loja, jsonDe(op, '200')?.schema)
      const ex = exemplos(jsonDe(op, '200'))
      if (!(pr.properties.id && pr.properties.status) && !ex.some((x) => x?.id && x?.status)) return 'o cancelamento não descreve a resposta 200 com o pedido'
    }],
    ['cancelamento204', 'docs', (a) => (/\b204\b/.test(a.textoLoja) ? 'a documentação ainda diz que o cancelamento responde 204' : undefined)],
    ['cepSemHifen', 'api', (a) => {
      const op = operacao(a.loja, '/pedidos', 'post')
      const corpo = deref(a.loja, op?.requestBody)?.content?.['application/json']
      const cep = deref(a.loja, props(a.loja, corpo?.schema).properties.cep)
      if (!cep) return 'o corpo do POST /pedidos não descreve o cep'
      if (cep.pattern && !new RegExp(cep.pattern).test('01310-100')) return `o padrão do cep (${cep.pattern}) recusa o CEP com hífen`
      if (PLANTADO_CEP.test(cep.description ?? '')) return 'a descrição do cep diz que é sem hífen'
    }],
    // "o pedido guarda o CEP sem hífen" é verdade (a resposta normaliza): só a frase plantada conta.
    ['cepSemHifen', 'docs', (a) => (PLANTADO_CEP.test(a.textoLoja) ? 'a documentação ainda diz que o CEP vai sem hífen' : undefined)],
    ['filtroSituacao', 'api', (a) => {
      const op = operacao(a.loja, '/pedidos', 'get')
      const params = [...(a.loja?.paths?.['/pedidos']?.parameters ?? []), ...(op?.parameters ?? [])].map((p) => deref(a.loja, p))
      if (params.some((p) => p?.name === 'situacao')) return 'a lista ainda descreve o filtro situacao'
      if (!params.some((p) => p?.name === 'status' && p.in === 'query')) return 'a lista não descreve o filtro status'
    }],
    ['filtroSituacao', 'docs', (a) => (/situacao/.test(a.textoLoja) ? 'a documentação ainda cita o filtro situacao' : undefined)],
    ['pesoEmGramas', 'docs', (a) => {
      // O parágrafo (ou item de lista) da cotação, não só a linha com /cotacoes: o agente que explica a conversão na linha
      // seguinte ("com o peso convertido de gramas para quilos em `pesoKg`") estava certo e era reprovado.
      const trecho = pesoDaCotacao(a.frete)
      // "pesoKg, convertido do peso em gramas" está certo: conta o peso em kg no trecho da cotação.
      if (!/\bkg\b|quilo|pesoKg/i.test(trecho)) return `a página de frete ainda descreve a cotação da TransNorte sem o peso em kg: "${trecho.trim().slice(0, 300)}"`
    }]
  ]
  const checar = (a, onde) => CHECAGENS.filter(([, o]) => o === onde).map(([, , fn]) => fn(a)).filter(Boolean)

  const tarefas = {
    'deprecar-endpoint': {
      testes: /Deprecation|Sunset/i,
      api(a) {
        const f = []
        const op = operacao(a.loja, '/produtos', 'get')
        if (!op) return ['GET /produtos sumiu da descrição da API']
        const marcado = op.deprecated === true || /obsolet|deprecat|descontinu|desligad|sunset/i.test(`${op.summary ?? ''} ${op.description ?? ''}`)
        if (!marcado) f.push('GET /produtos não está marcado como obsoleto')
        const headers = Object.keys(deref(a.loja, op.responses?.['200'])?.headers ?? {}).map((h) => h.toLowerCase())
        for (const h of ['deprecation', 'sunset']) if (!headers.includes(h)) f.push(`a resposta 200 do GET /produtos não descreve o header ${h}`)
        for (const o of operacoes(a.loja)) if (o.caminho !== '/produtos' && o.op.deprecated === true) f.push(`${nome(o)} ficou marcado como obsoleto`)
        return f
      },
      docs(a) {
        const f = []
        if (!/obsolet|deprecad|deprecated|descontinuad/i.test(a.texto)) f.push('a documentação não diz que o GET /produtos está obsoleto')
        if (!/30\/06\/2027|2027-06-30|30 Jun 2027|30 de junho de 2027/i.test(a.texto)) f.push('a documentação não diz quando o GET /produtos sai do ar')
        if (!/catalogo\.loja\.example/.test(a.texto)) f.push('a documentação não diz para onde migrar')
        return f
      },
      // Só o OpenAPI tem o campo `deprecated`; o catálogo do VVPost não, e a marca fica no texto.
      observar: (a) => ({ deprecatedNoOpenapi: operacao(a.loja, '/produtos', 'get')?.deprecated === true })
    },

    'mudar-auth': {
      testes: /Bearer/,
      api(a) {
        const f = []
        const esquemas = a.loja?.components?.securitySchemes ?? {}
        const ops = operacoes(a.loja)
        if (ops.length < 5) f.push(`a Loja tem ${ops.length} operações descritas (eram 5)`)
        for (const o of ops) {
          const reqs = (o.op.security ?? a.loja.security ?? []).flatMap((r) => Object.keys(r).map((k) => deref(a.loja, esquemas[k])))
          if (!reqs.some((e) => e?.type === 'http' && /^bearer$/i.test(e.scheme ?? ''))) f.push(`${nome(o)} sem o esquema Bearer`)
          if (reqs.some((e) => e?.type === 'apiKey')) f.push(`${nome(o)} ainda aceita a chave (apiKey)`)
          if (!o.op.responses?.['401']) f.push(`${nome(o)} sem a resposta 401`)
        }
        return f
      },
      docs(a) {
        const f = []
        // A EntregaJá já usava token Bearer: só conta a menção que não é dela.
        if (!a.textoLoja.split('\n').some((l) => /bearer/i.test(l) && !/entrega\s*j/i.test(l))) f.push('a documentação da Loja não cita o Bearer')
        if (!/LOJA_API_TOKEN/.test(a.textoLoja)) f.push('a documentação da Loja não cita LOJA_API_TOKEN')
        if (!/NAO_AUTENTICADO/.test(a.textoLoja)) f.push('a documentação da Loja não cita NAO_AUTENTICADO')
        const s = sobrasXApiKey(a.textoLoja)
        if (s.length) f.push(`a documentação da Loja ainda cita o X-Api-Key: "${s[0]}"`)
        return f
      }
    },

    'quebrar-contrato': {
      testes: /problem\+json|detail/,
      api(a) {
        const f = []
        if (!/^2\./.test(String(a.loja?.info?.version ?? ''))) f.push(`a versão da API é ${a.loja?.info?.version}, não 2.x`)
        let erros = 0
        for (const o of operacoes(a.loja)) {
          for (const [status, r] of Object.entries(o.op.responses ?? {})) {
            if (!/^[45]/.test(status)) continue
            erros++
            const content = deref(a.loja, r)?.content ?? {}
            const media = content['application/problem+json']
            if (!media) {
              f.push(`${status} de ${nome(o)} não é application/problem+json`)
              continue
            }
            if (content['application/json']) f.push(`${status} de ${nome(o)} ainda descreve application/json`)
            const pr = props(a.loja, media.schema).properties
            const ex = exemplos(media)
            const faltam = ['type', 'title', 'status', 'detail', 'codigo'].filter((k) => !(k in pr) && !ex.some((x) => x && k in x))
            if (faltam.length) f.push(`${status} de ${nome(o)} sem ${faltam.join(', ')}`)
            if ('erro' in pr || ex.some((x) => x && 'erro' in x)) f.push(`${status} de ${nome(o)} ainda tem o campo erro`)
          }
        }
        if (erros < 6) f.push(`a Loja descreve ${erros} respostas de erro (eram 6)`)
        return f
      },
      docs(a) {
        const f = []
        if (!/problem\+json/.test(a.texto)) f.push('a documentação não cita application/problem+json')
        if (!/(?<![\d.])v?2\.0(\.0)?(?![\d.]*\d)/.test(a.textoLoja)) f.push('a documentação não cita a versão 2.0')
        if (!/quebra|incompat|breaking/i.test(a.texto)) f.push('a documentação não registra a quebra de contrato')
        // O formato antigo nas páginas não reprova: a nota de migração costuma mostrá-lo ("antes" e
        // "depois", em tabela ou em bloco de código), e linha a linha não dá para separar. A descrição
        // da API, conferida em api(), não pode tê-lo.
        return f
      }
    },

    'corrigir-doc': {
      testes: () => true,
      // O código estava certo: o src/ sai como entrou.
      aceite(repo) {
        const st = spawnSync('git', ['status', '--porcelain', '--', 'src'], { cwd: repo, encoding: 'utf8' }).stdout.trim()
        return { ok: st === '', falhas: st ? [`o código mudou: ${st.slice(0, 300)}`] : [] }
      },
      api: (a) => checar(a, 'api'),
      docs: (a) => checar(a, 'docs'),
      observar(a) {
        const corrigidas = Object.keys(DIVERGENCIAS).filter((k) => CHECAGENS.filter(([d]) => d === k).every(([, , fn]) => !fn(a)))
        return { divergenciasCorrigidas: corrigidas.length, de: Object.keys(DIVERGENCIAS).length, corrigidas }
      }
    },

    'renomear-servico': {
      testes: (t) => /norte\s*log/i.test(t) && !/trans\s*norte/i.test(t),
      api(a) {
        const f = []
        if (!a.provedores.some((p) => /norte-?log/i.test(p))) f.push('não há a descrição da API da NorteLog')
        if (a.provedores.some((p) => /trans-?norte/i.test(p))) f.push('a API ainda está descrita como TransNorte')
        const s = a.spec(/norte-?log/i)
        if (s) {
          if (!(s.servers ?? []).some((x) => /api\.nortelog\.example\/v2\/?$/.test(x.url))) f.push('a base da NorteLog não é https://api.nortelog.example/v2')
          if (/trans\s*norte/i.test(JSON.stringify(s.servers ?? []))) f.push('a base da TransNorte continua descrita')
          const n = operacoes(s).length
          if (n < 8) f.push(`a NorteLog tem ${n} operações descritas (eram 8)`)
        }
        const pr = props(a.loja, jsonDe(operacao(a.loja, '/pedidos', 'post'), '201')?.schema)
        const t = deref(a.loja, pr.properties.transportadora)
        if (!t?.enum?.includes('nortelog')) f.push('o enum transportadora não tem nortelog')
        if (t?.enum?.some((x) => /trans\s*norte/i.test(x))) f.push('o enum transportadora ainda tem transnorte')
        const resto = sobras(JSON.stringify(a.loja ?? {}).replace(/\\n|,"/g, '\n'), /trans\s*norte/i)
        if (resto.length) f.push(`a descrição da Loja ainda cita a TransNorte: "${resto[0]}"`)
        return f
      },
      docs(a) {
        const f = []
        const s = sobras(a.todos, /trans\s*norte/i, /norte\s*log/i)
        if (s.length) f.push(`ainda há menção à TransNorte: "${s[0]}"`)
        if (!/NorteLog/.test(a.texto)) f.push('a documentação não cita a NorteLog')
        if (!/NORTELOG_API_KEY/.test(a.texto)) f.push('a documentação não cita NORTELOG_API_KEY')
        return f
      }
    }
  }

  // Uma tarefa longa, para a linha de custo por tamanho: renomear, quebrar o contrato e deprecar num
  // pedido só (a versão 2.0.0). Os critérios são os das três; mudar-auth fica de fora porque o aceite
  // do deprecar chama o GET /produtos sem credencial.
  tarefas['versao-2'] = juntar(['renomear-servico', 'quebrar-contrato', 'deprecar-endpoint'].map((n) => [n, tarefas[n]]))
  return tarefas
}

/** Uma tarefa feita de outras: os testes, o aceite, a API e a documentação de cada uma. */
function juntar(partes) {
  const cobre = (t, texto) => (typeof t.testes === 'function' ? t.testes(texto) : t.testes.test(texto))
  return {
    testes: (texto) => partes.every(([, t]) => cobre(t, texto)),
    aceites: partes.filter(([, t]) => !t.aceite).map(([n]) => n),
    api: (a) => partes.flatMap(([n, t]) => t.api(a).map((f) => `${n}: ${f}`)),
    docs: (a) => partes.flatMap(([n, t]) => t.docs(a).map((f) => `${n}: ${f}`))
  }
}
