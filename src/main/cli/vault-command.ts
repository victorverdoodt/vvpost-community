import type { Io } from './index'
import { inLocale, SECRETS_HELP_EN } from './help-en'
import { t } from '../i18n'

/**
 * `vvpost secrets`: os valores das variáveis secretas no cofre local, sem o app. O valor nunca
 * entra pela linha de comando (fica no histórico do shell e na lista de processos): vem do
 * prompt sem eco no terminal ou do stdin num pipe. Nenhum comando mostra um valor.
 */

// i18n-ignore-next-line: a ajuda em inglês fica em help-en.ts.
const SECRETS_HELP_PT = `Uso: vvpost secrets <list | set | gen | rm | approve | engine-token> [opções]

  vvpost secrets list                  Cada variável secreta por ambiente: configurada ou pendente
  vvpost secrets set <ambiente> <VAR>  Grava o valor no cofre local. No terminal, pede o valor sem
                                       mostrar; num pipe, lê do stdin (ex.: pass show api | vvpost
                                       secrets set dev API_TOKEN)
  vvpost secrets gen <ambiente> <VAR>  Gera um valor aleatório e grava sem mostrar, para chave que o próprio
                                       projeto define (não credencial de terceiro). vvpost secrets gen --help
  vvpost secrets rm <ambiente> <VAR>   Apaga o valor do cofre local
  vvpost secrets approve <ambiente> <conector>
                                       Aprova os destinos de agora do conector para os segredos do
                                       cofre que ele usa (pede confirmação no terminal). call, run e
                                       o MCP recusam mandar um segredo para destino não aprovado
  vvpost secrets engine-token          O token com que um contêiner da máquina lê o Secret Engine
                                       ("containers" ligado). vvpost secrets engine-token --help

Opções:
  --workspace <pasta>   Workspace VVPost (padrão: $VVPOST_WORKSPACE ou a pasta atual)
  --project <id>        Projeto do workspace (padrão: $VVPOST_PROJECT). Cada projeto tem o seu cofre,
                        que vence o do Compartilhado no mesmo ambiente
  --json -              list em JSON no stdout

O cofre fica fora da pasta do workspace, cifrado, com a chave no cofre do sistema. Só variáveis
declaradas com "isSecret": true num ambiente aceitam valor.
`

export const secretsHelp = (): string => inLocale(SECRETS_HELP_PT, SECRETS_HELP_EN)

type Row = { environment: string; variable: string; state: 'configured' | 'missing'; generated?: true }

export async function secretsCommand(dir: string, io: Io, args: string[], asJson: boolean): Promise<number> {
  const [action, envId, variable, ...rest] = args
  if (action === undefined || action === 'help') {
    io.stdout(secretsHelp())
    return action === undefined ? 2 : 0
  }
  if (!['list', 'set', 'rm', 'approve'].includes(action)) {
    io.stderr(`vvpost secrets: ${t('ação desconhecida "{action}" (use list, set, gen, rm ou approve)', { action })}\n`)
    return 2
  }
  const expected = action === 'list' ? 0 : 2
  const given = [envId, variable, ...rest].filter((a) => a !== undefined).length
  if (given !== expected) {
    io.stderr(
      action === 'list'
        ? `vvpost secrets list: ${t('argumento inesperado "{arg}"', { arg: envId })}\n`
        : action === 'approve'
          ? `vvpost secrets approve: ${t('use vvpost secrets approve <ambiente> <conector>')}\n`
          : `vvpost secrets ${action}: ${t('use vvpost secrets {action} <ambiente> <VAR>', { action })}${given > 2 ? ` ${t('(o valor não vai na linha de comando: digite no prompt ou mande pelo stdin)')}` : ''}\n`
    )
    return 2
  }
  const [{ loadWorkspace }, { mergeSecrets }, { updateVault, readVaultGenerated, destinationKey }] = await Promise.all([
    import('@vvpost/core/connectors/workspace'),
    import('../workspace/vault'),
    import('@vvpost/core/vault')
  ])
  const ws = await loadWorkspace(dir)
  const vaultProblem = ws.issues.find((i) => /cofre|secrets\.local\.json/.test(i.file))
  if (vaultProblem) {
    io.stderr(`vvpost secrets: ${vaultProblem.message}\n`)
    return 2
  }

  if (action === 'list') {
    const rows: Row[] = []
    // A marca de gerado é só deste cofre (o do projeto); um valor que veio de outro lugar não leva a marca.
    const { generated } = await readVaultGenerated(dir).catch(() => ({ generated: {} as Record<string, unknown> }))
    for (const [id, env] of [...ws.environments].sort(([a], [b]) => a.localeCompare(b))) {
      for (const [name, v] of Object.entries(env.variables)) {
        if (!v.isSecret) continue
        const value = ws.secrets[id]?.[name]
        const configured = value !== undefined && value !== '' && value !== '__REQUIRED_SECRET__'
        rows.push({ environment: id, variable: name, state: configured ? 'configured' : 'missing', ...(configured && generated[destinationKey(id, name)] !== undefined ? { generated: true as const } : {}) })
      }
    }
    if (asJson) {
      io.stdout(`${JSON.stringify({ secrets: rows }, null, 2)}\n`)
      return 0
    }
    if (rows.length === 0) {
      io.stdout(`${t('Nenhuma variável secreta nos ambientes do workspace.')}\n`)
      return 0
    }
    const width = Math.max(...rows.map((r) => `${r.environment}  ${r.variable}`.length))
    for (const r of rows) io.stdout(`${`${r.environment}  ${r.variable}`.padEnd(width)}  ${r.state === 'configured' ? (r.generated ? t('gerado (dev)') : t('configurado')) : t('pendente')}\n`)
    const missing = rows.filter((r) => r.state === 'missing').length
    if (missing) io.stdout(`\n${t('{n} pendente: vvpost secrets set <ambiente> <VAR>', { n: missing, plural: '{n} pendentes: vvpost secrets set <ambiente> <VAR>' })}\n${t('Chave que o próprio projeto define (não de terceiro): vvpost secrets gen <ambiente> <VAR>')}\n`)
    return 0
  }

  if (action === 'approve') return approveCommand(ws, io, envId!, variable!)

  const env = ws.environments.get(envId!)
  if (!env) {
    io.stderr(`vvpost secrets: ${t('ambiente "{id}" não existe ({available})', { id: envId, available: [...ws.environments.keys()].join(', ') || t('nenhum ambiente') })}\n`)
    return 2
  }
  const declared = env.variables[variable!]
  if (action === 'set' && !declared?.isSecret) {
    io.stderr(
      declared
        ? `vvpost secrets: ${t('{variable} não é secreta em {env}; marque "isSecret": true e "value": "__REQUIRED_SECRET__" no ambiente antes de gravar o valor no cofre', { variable, env: envId })}\n`
        : `vvpost secrets: ${t('{env} não declara {variable}; declare a variável com "isSecret": true no ambiente', { variable, env: envId })}\n`
    )
    return 2
  }

  if (action === 'rm') {
    let had = false
    await updateVault(dir, (store) => {
      had = store[envId!]?.[variable!] !== undefined
      if (had) delete store[envId!]![variable!]
    })
    io.stdout(`${envId}/${variable}: ${had ? t('removido do cofre local') : t('não havia valor neste cofre')}\n`)
    return 0
  }

  if (!io.readSecret) {
    io.stderr(`vvpost secrets set: ${t('sem terminal nem stdin para ler o valor')}\n`)
    return 2
  }
  const value = await io.readSecret(`${t('Valor de {variable} em {env}:', { variable, env: envId })} `)
  if (value === '') {
    io.stderr(`vvpost secrets set: ${t('valor vazio; nada foi gravado')}\n`)
    return 2
  }
  await mergeSecrets(dir, [{ environmentId: envId!, variable: variable!, value }])
  await (await import('../project/destinations')).approveNewSecrets(dir, [{ environmentId: envId!, variable: variable! }])
  io.stdout(`${envId}/${variable}: ${t('gravado no cofre local')}\n`)
  return 0
}

/**
 * `vvpost secrets approve <ambiente> <conector>`: os destinos de agora do conector passam a valer para os
 * segredos do cofre que ele usa. Só com a pessoa no terminal: sem terminal (um agente, um pipe) recusa,
 * senão quem trocou o baseUrl no disco aprovaria o próprio host.
 */
async function approveCommand(ws: import('@vvpost/core/connectors/workspace').LoadedWorkspace, io: Io, envId: string, connectorId: string): Promise<number> {
  if (!ws.environments.has(envId)) {
    io.stderr(`vvpost secrets approve: ${t('ambiente "{id}" não existe ({available})', { id: envId, available: [...ws.environments.keys()].join(', ') || t('nenhum ambiente') })}\n`)
    return 2
  }
  if (!ws.connectors.has(connectorId)) {
    io.stderr(`vvpost secrets approve: ${t('conector "{id}" não existe ({available})', { id: connectorId, available: [...ws.connectors.keys()].join(', ') })}\n`)
    return 2
  }
  const [{ connectorReach, approveDestinations }, { readVaultDestinations, destinationKey }] = await Promise.all([import('../project/destinations'), import('@vvpost/core/vault')])
  const { secrets, destinations } = await readVaultDestinations(ws.dir)
  const reach = connectorReach(ws, secrets, connectorId, envId)
  const pending = (reach?.secrets ?? [])
    .map((secret) => ({ secret, origins: reach!.origins.filter((o) => !destinations[destinationKey(envId, secret)]?.includes(o)) }))
    .filter((p) => p.origins.length)
  if (!pending.length) {
    io.stdout(`${t('Nada a aprovar: {connector} em {env} já só vai para destinos aprovados.', { connector: connectorId, env: envId })}\n`)
    return 0
  }
  for (const p of pending) io.stderr(`  ${p.secret} → ${p.origins.join(', ')}\n`)
  const ok = io.confirm ? await io.confirm(t('Aprovar esses destinos para os segredos de {env}? [s/N] ', { env: envId })) : null
  if (ok === null) {
    io.stderr(`vvpost secrets approve: ${t('precisa de um terminal para confirmar (a aprovação é da pessoa, não de um script)')}\n`)
    return 3
  }
  if (!ok) {
    io.stderr(`${t('Nada foi aprovado.')}\n`)
    return 1
  }
  await approveDestinations(ws, { connectors: [connectorId], environments: [envId] })
  io.stdout(`${t('{connector} em {env}: destinos aprovados.', { connector: connectorId, env: envId })}\n`)
  return 0
}
