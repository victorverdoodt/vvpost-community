// Sem manutenção automática do Git nos repositórios temporários da suíte. Desde o Git 2.47 o fetch, o merge e o commit
// disparam `git maintenance run --auto` em segundo plano (maintenance.autoDetach), e esse processo ainda grava em
// .git/objects quando o afterEach apaga a pasta: o rmSync falhava com ENOTEMPTY (page-repo, Ubuntu com Git 2.56, 22/12).
// Vai pelas GIT_CONFIG_* do ambiente, que valem para o git do teste e para o que o app chama, sem tocar o config de quem
// roda; quem monta as próprias GIT_CONFIG_* soma às que já existem (gitAuthEnv).
const n = Number(process.env['GIT_CONFIG_COUNT'] ?? 0) || 0
const keys = Array.from({ length: n }, (_, i) => process.env[`GIT_CONFIG_KEY_${i}`])
if (!keys.includes('maintenance.auto')) {
  process.env[`GIT_CONFIG_KEY_${n}`] = 'maintenance.auto'
  process.env[`GIT_CONFIG_VALUE_${n}`] = 'false'
  process.env['GIT_CONFIG_COUNT'] = String(n + 1)
}
