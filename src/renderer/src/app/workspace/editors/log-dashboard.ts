import type { LogEndpoint } from '@shared/live-logs'
import { t } from '../../../i18n'

// The saved document contains a source reference. Event data only enters the sandbox after approval.
export function dashboardHtml(connector: string, endpoint: LogEndpoint) {
  const spec = JSON.stringify({ events: { kind: 'logs', connector, endpoint, filter: { limit: 150 } } }).replaceAll(
    '<',
    '\\u003c',
  )
  /* i18n-ignore */ return `<!doctype html>
<meta charset="utf-8">
<script type="application/json" id="vvpost-sources">${spec}</script>
<style>
*{box-sizing:border-box}
body{margin:0;padding:clamp(14px,4vw,38px);font:14px system-ui;color:var(--vvpost-fg,inherit)}
header,article{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap}
h1{font-size:22px;letter-spacing:-.6px;margin:0}h2{margin:24px 0 12px;font-size:14px}
section{display:grid;grid-template-columns:repeat(auto-fit,minmax(108px,1fr));gap:10px;margin:18px 0}
section div{padding:14px;border:1px solid #8594ac55;border-radius:12px}
strong{display:block;font-size:26px;font-variant-numeric:tabular-nums}
small,time{opacity:.72;font-size:12px}
article{border-bottom:1px solid #8594ac38;padding:9px 0;overflow-wrap:anywhere}
b{font-size:12px}code{flex:1;min-width:130px;white-space:pre-wrap}
.error{color:#e35360}.warn{color:#cd8917}
meter{width:100%;height:14px;accent-color:#138d80}
</style>
<header><h1>${t('Painel de logs')}</h1><small id="source"></small></header>
<section id="numbers"></section>
<h2>${t('Volume por serviço')}</h2><main id="services"></main>
<h2>${t('Eventos recentes')}</h2><main id="events"></main>
<script>
const feed=window.vvpost.data.events
function item(parent,tag,text,cls){
 const n=document.createElement(tag)
 n.textContent=text
 if(cls)n.className=cls
 parent.append(n)
 return n
}
const byId=id=>document.getElementById(id)
byId('source').textContent=feed.connector+' · '+feed.status+' · '+new Date().toLocaleTimeString()
for(const [label,count,cls] of [['${t('Eventos')}',feed.matching,''],['${t('Erros')}',feed.counts.error,'error'],['${t('Avisos')}',feed.counts.warn,'warn']]){
 const card=item(byId('numbers'),'div','')
 item(card,'small',label)
 item(card,'strong',count,cls)
}
for(const [service,n] of feed.services){
 const box=item(byId('services'),'div','')
 const line=item(box,'header','')
 item(line,'span',service||'—')
 item(line,'b',n)
 const bar=item(box,'meter','')
 bar.max=Math.max(1,feed.matching)
 bar.value=n
}
if(!feed.rows.length)item(byId('events'),'small','${t('Nenhum evento ainda')}')
for(const row of feed.rows.slice(0,30)){
 const line=item(byId('events'),'article','')
 item(line,'time',new Date(row.at).toLocaleTimeString())
 item(line,'b',row.level,row.level)
 item(line,'span',row.service)
 item(line,'code',row.message)
}
</script>`
}
