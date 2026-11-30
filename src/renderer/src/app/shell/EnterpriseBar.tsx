import { useEffect, useState, type ReactNode } from 'react'
import { Building2, KeyRound, Play, PowerOff, Scale, ShieldCheck } from 'lucide-react'
import type { EnterprisePolicy, RemoteRunTarget, SecretEngineState, WorkspaceInfo } from '@shared/ipc'
import { cx, PROVIDER_NAME } from '../../design-system'
import { useIdentity } from './useIdentity'
import { t } from '../../i18n'

/**
 * Barra de contexto Enterprise: onde cada coisa acontece, sem abrir
 * menus. Organização e sessão, papéis no projeto aberto, de onde vêm os segredos e para onde vai
 * uma execução. Só existe com o módulo Enterprise instalado; sem ele o app é local e não mostra
 * nada disso. Estados ruins (sessão expirada, sem papel, mock ligado) ganham cor e texto.
 */
export function EnterpriseBar(props: { workspace: WorkspaceInfo | null; engine: SecretEngineState | null }) {
  const { identity, signIn } = useIdentity()
  const [target, setTarget] = useState<RemoteRunTarget | null>(null)
  const enterprise = identity?.enterprise
  const status = enterprise?.session.status

  // O destino do runner depende da sessão: relido quando ela muda.
  useEffect(() => {
    if (!enterprise?.available) return
    void window.vvpost.getRemoteRunTarget().then(setTarget)
  }, [enterprise?.available, status, enterprise?.organization?.id])

  if (!enterprise?.available) return null
  const session = enterprise.session
  const signedIn = session.status === 'signedIn'
  const project = props.workspace?.name
  const roles = signedIn
    ? (enterprise.permissions ?? []).filter((p) => p.project === '*' || p.project === project).flatMap((p) => p.roles)
    : []
  const engine = props.engine

  return (
    <section
      aria-label={t('Contexto Enterprise')}
      className="flex h-7 shrink-0 items-center gap-4 overflow-hidden border-b border-border bg-panel px-3 text-[11px] whitespace-nowrap text-muted"
    >
      <Item icon={<Building2 size={12} aria-hidden />} label={t('Organização')}>
        {signedIn ? (
          <>
            <span className="text-fg">{enterprise.organization?.name ?? t('sem organização')}</span>
            {session.user && (
              <span>
                {' '}
                · {session.user.name}
                {session.provider && ` (${PROVIDER_NAME[session.provider]})`}
              </span>
            )}
          </>
        ) : (
          <span className={cx(session.status === 'expired' ? 'text-warning' : '')}>
            {session.status === 'expired'
              ? t('sessão expirada')
              : session.status === 'signingIn'
                ? t('entrando…')
                : t('desconectado')}
            {session.status !== 'signingIn' && (
              <button type="button" onClick={signIn} className="ml-1.5 rounded px-1 text-accent hover:underline">
                {session.status === 'expired' ? t('Entrar novamente') : t('Entrar')}
              </button>
            )}
          </span>
        )}
      </Item>
      {signedIn && (
        <Item icon={<ShieldCheck size={12} aria-hidden />} label={t('Papéis no projeto')}>
          {!project ? (
            <span>{t('nenhum projeto aberto')}</span>
          ) : roles.length ? (
            <span className="text-fg">{[...new Set(roles)].join(', ')}</span>
          ) : (
            <span className="text-warning" title={t('Autenticado não é autorizado: a organização não dá papel neste projeto')}>
              {t('sem papel em {project}', { project })}
            </span>
          )}
        </Item>
      )}
      {signedIn && enterprise.policy && <PolicyItem policy={enterprise.policy} />}
      {!!identity?.features?.length && (
        <Item icon={<PowerOff size={12} aria-hidden />} label={t('Recursos desligados')}>
          <span
            className="text-warning"
            title={[t('Desligados pela organização:'), ...identity.features.map((f) => `${f.label} (${f.source})`)].join('\n')}
          >
            {identity.features.length === 1 ? t('{label} desligado', { label: identity.features[0]!.label }) : t('{length} recursos desligados', { length: identity.features.length })}
          </span>
        </Item>
      )}
      <Item icon={<KeyRound size={12} aria-hidden />} label={t('Segredos')}>
        {engine?.status === 'running' && engine.mode === 'enterpriseProxy' ? (
          <span className="text-fg">{t('proxy corporativo')}</span>
        ) : engine?.status === 'running' ? (
          <span className="text-warning" title={t('O mock serve valores locais para testes; não é um cofre de produção')}>
            {t('mock local (não é cofre de produção)')}
          </span>
        ) : (
          <span title={t('Valores no cofre local, cifrado e só nesta máquina')}>{t('vault local')}</span>
        )}
      </Item>
      <Item icon={<Play size={12} aria-hidden />} label={t('Execução')}>
        <span className="text-fg">{t('local')}</span>
        {target && (
          <span title={target.hint}>
            {' '}
            {t('· runner remoto em {source}', { source: target.source })}
            {!target.signedIn && t(' (entre para usar)')}
          </span>
        )}
      </Item>
    </section>
  )
}

const VAULT_NAME: Record<string, string> = {
  azureKeyVault: 'Azure Key Vault',
  awsSecretsManager: 'AWS Secrets Manager',
  hashicorpVault: 'HashiCorp Vault'
}

/** O que a política do agente restringe no MCP, uma linha por limite. */
function agentPolicyLines(m: EnterprisePolicy['mcp']): string[] {
  if (!m) return []
  return [
    ...(m.readOnly ? [t('Agente (MCP) somente leitura: nada é enviado para as APIs')] : []),
    ...(m.noWrite ? [t('Agente (MCP) não edita o projeto')] : []),
    ...(m.allowMethods ? [t('Métodos do agente: {methods}', { methods: m.allowMethods.join(', ') || t('nenhum') })] : []),
    ...(m.allowEnvironments ? [t('Ambientes do agente: {environments}', { environments: m.allowEnvironments.join(', ') || t('nenhum') })] : []),
    ...(m.protectedEnvironments?.length ? [t('Ambientes protegidos para o agente: {x1}', { x1: m.protectedEnvironments.join(', ') })] : []),
    ...(m.requestsPerMinute !== undefined ? [t('Agente: até {requestsPerMinute} requisições por minuto', { requestsPerMinute: m.requestsPerMinute })] : []),
    ...(m.maxConcurrent !== undefined ? [t('Agente: até {maxConcurrent} requisições ao mesmo tempo', { maxConcurrent: m.maxConcurrent })] : []),
    ...(m.reviewApprovers?.length ? [t('Revisão de auth, destino e código aprovada no console por {x1}', { x1: m.reviewApprovers.join(', ') })] : [])
  ]
}

/** Política efetiva do Control Plane: o resumo na barra e o resto no title. Só mostra; quem aplica é o módulo. */
function PolicyItem(props: { policy: EnterprisePolicy }) {
  const p = props.policy
  const scope = p.project ? t('do projeto {project}', { project: p.project }) : t('da organização')
  const ttl = p.maxCacheTtlSeconds
  const details = [
    t('Política {scope} no Control Plane', { scope }),
    !p.secretsProxyEnabled
      ? t('Cloud Proxy de segredos bloqueado')
      : p.secretsBroker
        ? t('Segredos pelo broker do Control Plane (o desktop não fala com o cofre)')
        : t('Cloud Proxy de segredos liberado'),
    p.allowWrites ? t('Gravação no cofre permitida') : 'Cofre somente leitura',
    t('Cofres aceitos: {vaults}', { vaults: p.allowedSecretProviders.map((v) => VAULT_NAME[v] ?? v).join(', ') || t('nenhum') }),
    ...(p.allowedUpstreamHosts.length ? [t('Hosts de cofre aprovados: {x1}', { x1: p.allowedUpstreamHosts.join(', ') })] : []),
    ...(ttl !== undefined ? [ttl === 0 ? t('Sem cache em memória') : t('Cache em memória de até {ttl}', { ttl: formatTtl(ttl) })] : []),
    ...(p.agentPiiDetection ? [t('Dados pessoais detectados pelo formato e mascarados para o agente (MCP)')] : []),
    ...agentPolicyLines(p.mcp),
    t('Lida às {x1}', { x1: new Date(p.fetchedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) })
  ].join('\n')
  return (
    <Item icon={<Scale size={12} aria-hidden />} label={t('Política')}>
      <span title={details}>
        {!p.secretsProxyEnabled ? (
          <span className="text-warning">{t('Cloud Proxy bloqueado')}</span>
        ) : (
          <span className="text-fg">{p.secretsBroker ? t('segredos pelo broker') : t('Cloud Proxy liberado')}</span>
        )}
        <span> · {p.allowWrites ? t('grava no cofre') : t('somente leitura')}</span>
      </span>
    </Item>
  )
}

function formatTtl(seconds: number): string {
  return seconds % 60 === 0 ? `${seconds / 60} min` : `${seconds} s` // i18n-ignore: unidades
}

function Item(props: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      {props.icon}
      <span className="sr-only">{props.label}: </span>
      <span className="truncate">{props.children}</span>
    </span>
  )
}
