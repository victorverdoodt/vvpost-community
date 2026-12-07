// A mesma Loja API em outras linguagens, para medir se o efeito do VVPost depende da stack.
// Cada stack tem o código em stacks/<stack>/codigo (no lugar de projeto/, que é o Node), os comandos de
// teste e de subida, os comandos que o agente pode rodar e as trocas de texto nas páginas e no CLAUDE.md
// das variantes (que citam os arquivos e os comandos do Node).
// A correção é a mesma: a descrição da API e as páginas pelos mesmos critérios, os testes do agente pelo
// comando da stack e o aceite por fora, pela API no ar (aceite-http.mjs), em vez dos testes em JavaScript.
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const AQUI = dirname(fileURLToPath(import.meta.url))

// Os arquivos que as páginas de arquitetura citam, na ordem em que aparecem lá.
const ARQUIVOS_NODE = ['src/app.js', 'src/pedidos.js', 'src/frete/index.js', 'src/frete/transnorte.js', 'src/frete/entregaja.js', 'src/produtos.js']

function trocas({ arquivos, iniciar, testar, pastaTestes }) {
  return {
    ...Object.fromEntries(ARQUIVOS_NODE.map((f, i) => [`\`${f}\``, `\`${arquivos[i]}\``])),
    'npm start   # http://localhost:3000': `${iniciar}   # http://localhost:3000`,
    'npm test': testar,
    'Os testes ficam em `test/`': `Os testes ficam em \`${pastaTestes}\``
  }
}

const PYTHON_TESTE = 'python3 -m unittest discover -s tests -t .'
const JAVA_TESTE = 'mvn -q -o test'

export const STACKS = {
  python: {
    codigo: join(AQUI, 'python/codigo'),
    testar: ['python3', ['-m', 'unittest', 'discover', '-s', 'tests', '-t', '.']],
    pastaTestes: 'tests',
    iniciar: ['python3', ['-m', 'loja.server']],
    // O código em que o aceite procura sobras (a EntregaJá, a base v2).
    pastaCodigo: 'loja',
    permitidas: ['Bash(python3:*)', 'Bash(python:*)'],
    trocas: trocas({
      arquivos: ['loja/app.py', 'loja/pedidos.py', 'loja/frete/__init__.py', 'loja/frete/transnorte.py', 'loja/frete/entregaja.py', 'loja/produtos.py'],
      iniciar: 'python3 -m loja.server',
      testar: PYTHON_TESTE,
      pastaTestes: 'tests/'
    })
  },
  java: {
    codigo: join(AQUI, 'java/codigo'),
    // -o: as dependências já estão no ~/.m2 da máquina; o benchmark não depende da rede para compilar.
    testar: ['mvn', ['-q', '-o', 'test']],
    pastaTestes: 'src/test',
    iniciar: ['mvn', ['-q', '-o', 'compile', 'exec:java']],
    pastaCodigo: 'src/main',
    permitidas: ['Bash(mvn:*)', 'Bash(java:*)'],
    trocas: trocas({
      arquivos: [
        'src/main/java/loja/App.java',
        'src/main/java/loja/Pedidos.java',
        'src/main/java/loja/frete/Frete.java',
        'src/main/java/loja/frete/TransNorte.java',
        'src/main/java/loja/frete/EntregaJa.java',
        'src/main/java/loja/Produtos.java'
      ],
      iniciar: 'mvn -q -o compile exec:java',
      testar: JAVA_TESTE,
      pastaTestes: 'src/test/java/'
    })
  },
  dotnet: {
    codigo: join(AQUI, 'dotnet/codigo'),
    testar: ['dotnet', ['test', '--nologo', '-v', 'q']],
    pastaTestes: 'tests',
    iniciar: ['dotnet', ['run', '--project', 'src/Loja']],
    pastaCodigo: 'src',
    permitidas: ['Bash(dotnet:*)'],
    trocas: trocas({
      arquivos: ['src/Loja/App.cs', 'src/Loja/Pedidos.cs', 'src/Loja/Frete/Frete.cs', 'src/Loja/Frete/TransNorte.cs', 'src/Loja/Frete/EntregaJa.cs', 'src/Loja/Produtos.cs'],
      iniciar: 'dotnet run --project src/Loja',
      testar: 'dotnet test',
      pastaTestes: 'tests/'
    })
  }
}

// Uma stack de fora da árvore (um runtime em avaliação, por exemplo): BENCH_STACK_EXTRA aponta um módulo cujo default
// tem a mesma forma das de cima, mais o nome. Ela pode trazer `extensoes` (os arquivos de código, para o aceite),
// `montar(destino, variante)` (acerta a pasta depois da cópia) e `artefatos(variante, repo, padrao)` (de onde sai a
// descrição da API na correção).
if (process.env.BENCH_STACK_EXTRA) {
  const extra = (await import(pathToFileURL(resolve(process.env.BENCH_STACK_EXTRA)).href)).default
  if (!extra?.nome || STACKS[extra.nome]) throw new Error('BENCH_STACK_EXTRA: a stack precisa de um nome que ainda não exista')
  STACKS[extra.nome] = extra
}

// As tarefas que valem em qualquer stack: as de código, com aceite pela API no ar, e a consulta.
export const TAREFAS_STACK = ['alterar-endpoint', 'remover-dependencia', 'novo-endpoint', 'consultar-api', 'atualizar-integracao']

export function stackDe(nome) {
  if (!nome || nome === 'node') return null
  const s = STACKS[nome]
  if (!s) throw new Error(`stack desconhecida: ${nome} (${Object.keys(STACKS).join(', ')})`)
  return s
}
