#!/usr/bin/env node
// devtunnel falso para os testes: imita a saída do CLI da Microsoft (user show, user login -d,
// show, create, port create e host) e guarda o estado e as chamadas em $FAKE_DEVTUNNEL_STATE.
import { readFileSync, renameSync, writeFileSync } from 'node:fs'

const file = process.env.FAKE_DEVTUNNEL_STATE
const load = () => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return { loggedIn: false, tunnels: {}, calls: [] }
  }
}
// Escrita atômica (arquivo temporário e rename): o teste e o processo do túnel leem o estado enquanto outro escreve, e
// um arquivo pela metade virava JSON vazio no leitor.
const write = (data) => {
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(data))
  renameSync(tmp, file)
}
const state = load()
const args = process.argv.slice(2)
state.calls.push(args.join(' '))
const save = () => write(state)
save()
const say = (line) => process.stdout.write(`${line}\n`)
const fail = (line) => {
  process.stderr.write(`${line}\n`)
  process.exit(1)
}
const option = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}

const [a, b, c] = args
if (a === 'user' && b === 'show') {
  say(state.loggedIn ? 'Logged in as ana@example.com using Microsoft.' : 'Not logged in.')
} else if (a === 'user' && b === 'login') {
  const github = args.includes('-g')
  say(`To sign in, use a web browser to open the page ${github ? 'https://github.com/login/device' : 'https://microsoft.com/devicelogin'} and enter the code FAKE-1234 to authenticate.`)
  setTimeout(() => {
    state.loggedIn = true
    save()
    say(`Logged in as ana${github ? '' : '@example.com'} using ${github ? 'GitHub' : 'Microsoft'}.`)
  }, 50)
} else if (!state.loggedIn) {
  fail('Login required. Run devtunnel user login.')
} else if (a === 'show') {
  const tunnel = state.tunnels[b]
  if (!tunnel) fail(`Tunnel not found: ${b}`)
  say(`Tunnel ID             : ${b}.brs`)
  say(`Ports                 : ${tunnel.ports.length}`)
  for (const port of tunnel.ports) say(`  ${port}  http  https://${b}-${port}.brs.devtunnels.ms/`)
} else if (a === 'create') {
  state.tunnels[b] = { ports: [], anonymous: args.includes('--allow-anonymous') }
  save()
  say(`Tunnel ID             : ${b}.brs`)
} else if (a === 'port' && b === 'create') {
  state.tunnels[c].ports.push(Number(option('-p')))
  save()
  say(`Port ${option('-p')} created`)
} else if (a === 'host') {
  const temp = b === '-p'
  const id = temp ? 'tmpabc' : b
  const ports = temp ? [Number(option('-p'))] : state.tunnels[b]?.ports ?? []
  if (!ports.length) fail(`Tunnel ${id} has no ports`)
  if (process.env.FAKE_DEVTUNNEL_CRASH) fail('relay connection lost')
  say(`Connecting to host tunnel relay wss://brs-data.rel.tunnels.api.visualstudio.com/api/v1/Host/Connect/${id}`)
  for (const port of ports) {
    say(`Hosting port ${port} at https://${id}.brs.devtunnels.ms:${port}/, https://${id}-${port}.brs.devtunnels.ms/ and inspect it at https:/${id}-${port}-inspect.brs.devtunnels.ms/`)
  }
  say(`Ready to accept connections for tunnel: ${id}.brs`)
  const keep = setInterval(() => {}, 1000)
  // Quem fecha o túnel fica registrado: os testes conferem que nenhum processo sobra.
  const stop = (signal) => () => {
    clearInterval(keep)
    const now = load()
    now.calls.push(`closed ${id} (${signal})`)
    write(now)
    if (temp) say('Deleted temporary tunnel')
    process.exit(0)
  }
  process.on('SIGINT', stop('SIGINT'))
  process.on('SIGTERM', stop('SIGTERM'))
} else {
  fail(`unknown command: ${args.join(' ')}`)
}
