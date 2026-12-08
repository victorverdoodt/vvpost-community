import type { BackendFact, FactSource } from '../../core/src/docs/backend-facts'
import { citeByName, lineOf } from '../../core/src/docs/facts/shared'

/**
 * Kubernetes e Helm como infraestrutura: cada objeto de um manifesto (Deployment, StatefulSet, DaemonSet, Service,
 * Ingress, CronJob, Job, HorizontalPodAutoscaler, ConfigMap...) vira um fato `infra` pelo `Tipo/nome`
 * (`infra:Deployment/api`), com a imagem e as referências a outros objetos: o Service aos workloads pelo seletor, o
 * Ingress aos Services, o HPA ao alvo, o workload aos ConfigMaps e PVCs. O {{> c4 containers}} desenha os workloads e o
 * Ingress como os recursos do Terraform. No chart do Helm, o nome que vem de um template (`{{ include "x.fullname" . }}`)
 * vira o nome do chart (a pasta do Chart.yaml), e o próprio Chart.yaml é o fato `Chart/<nome>` com a versão.
 */

const YAML = /\.ya?ml$/i

/** Os tipos que o fato leva; o resto (Role, ServiceAccount, NetworkPolicy, CRDs) fica de fora. */
const KINDS = new Set([
  'Deployment',
  'StatefulSet',
  'DaemonSet',
  'ReplicaSet',
  'Pod',
  'Job',
  'CronJob',
  'Service',
  'Ingress',
  'IngressRoute',
  'HTTPRoute',
  'Gateway',
  'HorizontalPodAutoscaler',
  'ConfigMap',
  'PersistentVolumeClaim',
  'Rollout',
  'KnativeService'
])
const WORKLOADS = ['Deployment', 'StatefulSet', 'DaemonSet', 'Rollout']

/** O nome do chart pela pasta: charts/api/templates/x.yaml → api. */
function chartOf(file: string): string | undefined {
  const m = /(?:^|\/)([^/]+)\/templates\//.exec(file)
  return m?.[1]
}

/** O nome com os trechos do Helm trocados pelo nome do chart (`{{ .Release.Name }}-worker` → `api-worker`). */
function resolveName(raw: string, chart: string | undefined): string | undefined {
  let name = raw.trim().replace(/^['"]|['"]$/g, '')
  if (name.includes('{{')) {
    if (!chart) return undefined
    // `{{ .Values.adService.name }}`: o nome do serviço nos values (adservice); o resto do template é o nome do chart.
    name = name.replace(/\{\{-?\s*\.Values\.(\w+)\.(?:name|fullname|nameOverride)\s*-?\}\}/g, (_, v: string) => v.toLowerCase())
    // Outro valor dos values (`.Values.db.inClusterRedis.name`) não dá para ler daqui: o objeto fica de fora.
    if (/\.Values\./.test(name)) return undefined
    name = name
      .replace(/\{\{-?[^}]*\}\}/g, chart)
      .replace(new RegExp(`(?:${chart}-)+${chart}`, 'g'), chart)
  }
  return /^[\w.-]+$/.test(name) ? name : undefined
}

/** O valor de uma chave de primeiro nível dentro de um bloco recuado (metadata.name, spec.scaleTargetRef.name). */
const field = (doc: string, key: string): string | undefined => new RegExp(`^\\s+${key}\\s*:\\s*([^\\n#]+?)\\s*$`, 'm').exec(doc)?.[1]

/** Os objetos de um manifesto (um ou mais documentos separados por `---`). */
export function kubernetesObjects(file: string, text: string): BackendFact[] {
  const out: BackendFact[] = []
  const chart = chartOf(file)
  let offset = 0
  for (const doc of text.split(/^---[^\n]*$/m)) {
    const at = offset
    offset += doc.length + 4
    const kind = /^kind\s*:\s*['"]?(\w+)['"]?\s*$/m.exec(doc)?.[1]
    if (!kind || !KINDS.has(kind) || !/^apiVersion\s*:/m.test(doc)) continue
    const meta = /^metadata\s*:\s*\n((?:[ \t]+[^\n]*\n?)+)/m.exec(doc)?.[1] ?? ''
    const rawName = /^[ \t]{1,4}name\s*:\s*([^\n#]+?)\s*$/m.exec(meta)?.[1]
    const name = rawName && resolveName(rawName, chart)
    if (!name) continue
    const refs = new Set<string>()
    const resolved = (raw: string | undefined) => (raw ? resolveName(raw, chart) : undefined)
    if (kind === 'Service') {
      const selector = /^spec\s*:[\s\S]*?^\s+selector\s*:\s*\n\s+(?:app|app\.kubernetes\.io\/name|name|component)\s*:\s*([^\n#]+)/m.exec(doc)?.[1]
      const target = resolved(selector) ?? name
      for (const w of WORKLOADS) refs.add(`${w}/${target}`)
    }
    if (kind === 'Ingress' || kind === 'HTTPRoute' || kind === 'IngressRoute') {
      for (const m of doc.matchAll(/^\s+(?:service\s*:\s*\n\s+name|serviceName|-\s*name)\s*:\s*([^\n#]+)/gm)) {
        const s = resolved(m[1])
        if (s) refs.add(`Service/${s}`)
      }
    }
    if (kind === 'HorizontalPodAutoscaler') {
      const ref = /scaleTargetRef\s*:\s*\n((?:\s+[^\n]*\n?){1,4})/.exec(doc)?.[1] ?? ''
      const k = /kind\s*:\s*(\w+)/.exec(ref)?.[1]
      const n = resolved(/name\s*:\s*([^\n#]+)/.exec(ref)?.[1])
      if (k && n) refs.add(`${k}/${n}`)
    }
    for (const m of doc.matchAll(/^\s+-?\s*(configMapRef|configMapKeyRef|configMap|persistentVolumeClaim)\s*:\s*\n\s+(?:name|claimName)\s*:\s*([^\n#]+)/gm)) {
      const n = resolved(m[2])
      if (n) refs.add(`${m[1]!.startsWith('config') ? 'ConfigMap' : 'PersistentVolumeClaim'}/${n}`)
    }
    // O endereço de outro serviço no ambiente do contêiner (`value: "cartservice:7070"`, `http://pedidos:8080`).
    for (const m of doc.matchAll(/^\s+value\s*:\s*['"]?(?:[a-z]+:\/\/)?(\{\{[^}]*\}\}|[a-z][a-z0-9-]*)(?:\.[\w.-]+)?:\d{2,5}\b/gm)) {
      const s = resolved(m[1])
      if (s) refs.add(`Service/${s}`)
    }
    refs.delete(`${kind}/${name}`)
    const image = field(doc, '-?\\s*image')?.replace(/^['"]|['"]$/g, '')
    const cleanImage = image && !image.includes('{{') ? image : undefined
    const line = lineOf(text, at + Math.max(0, doc.search(/^kind\s*:/m)))
    out.push({
      kind: 'infra',
      name: `${kind}/${name}`,
      file,
      line,
      detail: cleanImage ? `k8s:${kind} · ${cleanImage}` : `k8s:${kind}`,
      attributes: { type: `k8s:${kind}`, refs: [...refs], ...(cleanImage && { image: cleanImage }) }
    })
  }
  return out
}

/** O Chart.yaml do Helm: o chart com a versão e as dependências. */
function helmChart(file: string, text: string): BackendFact[] {
  const name = /^name\s*:\s*['"]?([\w.-]+)['"]?\s*$/m.exec(text)?.[1]
  if (!name || !/^apiVersion\s*:/m.test(text)) return []
  const version = /^version\s*:\s*['"]?([\w.+-]+)['"]?\s*$/m.exec(text)?.[1]
  const deps = [...(/^dependencies\s*:\s*\n((?:[ \t-]+[^\n]*\n?)+)/m.exec(text)?.[1] ?? '').matchAll(/^\s*-?\s*name\s*:\s*['"]?([\w.-]+)/gm)].map((m) => `Chart/${m[1]}`)
  return [{ kind: 'infra', name: `Chart/${name}`, file, line: lineOf(text, text.search(/^name\s*:/m)), detail: version ? `helm:Chart · ${version}` : 'helm:Chart', attributes: { type: 'helm:Chart', refs: deps } }]
}

export const kubernetesSource: FactSource = {
  id: 'kubernetes',
  kinds: ['infra'],
  matches: (file) => YAML.test(file),
  facts(file, text) {
    if (/(^|\/)Chart\.ya?ml$/.test(file)) return helmChart(file, text)
    if (!/^kind\s*:/m.test(text) || !/^apiVersion\s*:/m.test(text)) return []
    return kubernetesObjects(file, text)
  },
  renameable: ['infra'],
  citation: (f) => citeByName('infra', f.name)
}
