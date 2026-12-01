import type { Connector } from '@shared/ipc'
import { SelectField, TextField } from './fields'
import { t } from '../../../i18n'

type OAuth2 = Extract<NonNullable<NonNullable<Connector['config']>['auth']>, { type: 'oauth2' }>

/**
 * Campos do OAuth2 (grant, URLs, cliente, escopo, formato do pedido de token): a auth oauth2 do
 * conector e o nó `oauth2` de um fluxo-base usam os mesmos.
 */
export function OAuth2Fields(props: { auth: OAuth2; onChange: (auth: OAuth2) => void; /** Painel estreito (Inspector do Flow Studio): um campo por linha. */ narrow?: boolean }) {
  const { auth } = props
  const patch = (p: Record<string, unknown>) => props.onChange({ ...auth, ...p } as OAuth2)
  // inject vazio sai do arquivo: o padrão é Authorization com "{{$tokenType}} {{$token}}".
  const setInject = (p: NonNullable<OAuth2['inject']>) => {
    const next = Object.fromEntries(Object.entries({ ...auth.inject, ...p }).filter(([, v]) => v !== undefined && v !== ''))
    patch({ inject: Object.keys(next).length ? next : undefined })
  }
  const field = (key: string, label: string, placeholder?: string) => (
    <TextField
      label={label}
      mono
      value={(auth as unknown as Record<string, string | undefined>)[key]}
      onChange={(v) => patch({ [key]: v })}
      placeholder={placeholder}
    />
  )
  return (
    <div className={props.narrow ? 'flex flex-col gap-3' : 'grid grid-cols-3 gap-3'}>
      <SelectField
        label={t('Grant')}
        value={auth.grantType}
        options={[
          { value: 'client_credentials', label: 'client_credentials' },
          { value: 'password', label: 'password' },
          { value: 'authorization_code', label: t('authorization_code (navegador)') }
        ]}
        onChange={(v) => patch({ grantType: v })}
      />
      {auth.grantType === 'authorization_code' && field('authUrl', 'Authorization URL', 'https://login.example.com/authorize')}
      {auth.grantType === 'authorization_code' && field('redirectUri', 'Redirect URI', 'http://127.0.0.1:<porta livre>/callback')}
      {auth.grantType === 'authorization_code' && (
        <SelectField
          label="PKCE"
          value={auth.pkce === false ? 'off' : 'on'}
          options={[
            { value: 'on', label: t('S256 (recomendado)') },
            { value: 'off', label: t('Desligado') }
          ]}
          onChange={(v) => patch({ pkce: v === 'on' ? undefined : false })}
        />
      )}
      {field('tokenUrl', 'Token URL', '/oauth/token')}
      {field('clientId', 'Client id')}
      {field('clientSecret', 'Client secret', '{{CLIENT_SECRET}}')}
      {auth.grantType === 'password' && field('username', t('Usuário'))}
      {auth.grantType === 'password' && field('password', 'Senha', '{{PASSWORD}}')}
      {field('scope', 'Scope')}
      {field('audience', 'Audience')}
      <SelectField
        label={t('Credenciais do cliente')}
        value={auth.clientAuthentication ?? 'basic'}
        options={[
          { value: 'basic', label: t('Authorization: Basic') },
          { value: 'body', label: t('No corpo') }
        ]}
        onChange={(v) => patch({ clientAuthentication: v })}
      />
      <SelectField
        label={t('Corpo do pedido de token')}
        value={auth.tokenRequestFormat ?? 'form'}
        options={[
          { value: 'form', label: t('Form (x-www-form-urlencoded)') },
          { value: 'json', label: 'JSON' }
        ]}
        onChange={(v) => patch({ tokenRequestFormat: v })}
      />
      <SelectField
        label={t('Token vai em')}
        value={auth.inject?.in ?? 'header'}
        options={[
          { value: 'header', label: t('Header') },
          { value: 'query', label: t('Query') }
        ]}
        onChange={(v) => setInject({ in: v === 'header' ? undefined : v })}
      />
      <TextField
        label={auth.inject?.in === 'query' ? t('Parâmetro do token') : t('Header do token')}
        mono
        value={auth.inject?.name}
        onChange={(v) => setInject({ name: v })}
        placeholder={auth.inject?.in === 'query' ? 'access_token' : 'Authorization'} // i18n-ignore
      />
      <TextField
        label={t('Valor do token')}
        mono
        value={auth.inject?.value}
        onChange={(v) => setInject({ value: v })}
        placeholder="{{$tokenType}} {{$token}}" // i18n-ignore
        hint={t('{{$token}} sozinho tira o prefixo Bearer; {{$tokenType}} é o token_type da resposta.')}
      />
    </div>
  )
}
