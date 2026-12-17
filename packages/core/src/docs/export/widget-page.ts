import { createHash } from 'node:crypto'

/**
 * O bloco vivo no site HTML exportado (docs/widgets.md): cada bloco ```widget vira um arquivo próprio em
 * assets/widgets/, aberto num iframe `sandbox="allow-scripts"` (origem opaca) com a mesma CSP sem rede do app. A ponte
 * vem montada no arquivo: vvpost.params, vvpost.data, vvpost.asset e o tema do site (claro ou escuro, pelo sistema), e o bloco só
 * avisa a altura à página (o vvpost-site.js ajusta o iframe).
 */

export const WIDGET_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; media-src data:; font-src data:; form-action 'none'"

const INPUT = /<script\s+type=["']application\/json["']\s+id=["']vvpost-input["']\s*>([\s\S]*?)<\/script>/i
const ASSET = /<script\s+type=["']application\/octet-stream["']\s+id=["']vvpost-asset["']\s+data-name=["']([^"']*)["']\s*>([A-Za-z0-9+/=\s]*)<\/script>/i

const FONTS = {
  'font-sans': 'Inter,"Segoe UI",system-ui,-apple-system,Roboto,sans-serif',
  'font-mono': '"JetBrains Mono","Cascadia Mono",Consolas,"SFMono-Regular",Menlo,monospace',
  'radius-control': '.35rem',
  'radius-card': '.5rem'
}
/** As cores do site (html-assets.ts) com os nomes dos tokens do app, para o mesmo bloco servir nos dois. */
const LIGHT = { surface: '#ffffff', panel: '#f7f7f9', elevated: '#ffffff', fg: '#1c2024', muted: '#60646c', faint: '#8b8d98', border: '#e0e1e6', 'border-subtle': '#ebebef', success: '#218358', warning: '#ab6400', danger: '#ce2c31', info: '#0d74ce' }
const DARK = { surface: '#111113', panel: '#18191b', elevated: '#212225', fg: '#edeef0', muted: '#b0b4ba', faint: '#777b84', border: '#2e3135', 'border-subtle': '#232527', success: '#3dd68c', warning: '#ffca16', danger: '#ff9592', info: '#70b8ff' }

/** O caminho do arquivo do bloco no site: o hash do conteúdo, para o mesmo bloco em duas páginas virar um arquivo só. */
export function widgetPagePath(html: string): string {
  return `assets/widgets/${createHash('sha256').update(html).digest('hex').slice(0, 16)}.html`
}

/** O documento do bloco: CSP, tema, a ponte e o HTML dele. */
export function widgetPage(html: string, accent: string): string {
  const input = INPUT.exec(html)?.[1]?.trim() || '{}'
  // O asset= vai para a ponte (que roda no <head>, antes do corpo), e a tag sai do corpo.
  const a = ASSET.exec(html)
  const asset = a ? { name: a[1]!, base64: a[2]!.replace(/\s+/g, '') } : null
  if (a) html = html.replace(a[0], '')
  // Só o JSON que a montagem escreveu (com < escapado); outro texto vira objeto vazio.
  let json = '{}'
  try {
    JSON.parse(input)
    json = input.replace(/</g, '\\u003c')
  } catch {
    json = '{}'
  }
  const light = { ...LIGHT, accent, 'accent-hover': accent, ...FONTS }
  const dark = { ...DARK, accent, 'accent-hover': accent, ...FONTS }
  const vars = (theme: Record<string, string>) => Object.entries(theme).map(([k, v]) => `--vvpost-${k}:${v}`).join(';')
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)
  const body = doctype ? html.slice(doctype[0].length) : html
  const bridge = `(function(){
var input=${json};
function freeze(v){if(v&&typeof v==='object'){Object.keys(v).forEach(function(k){freeze(v[k])});Object.freeze(v)}return v}
var dark=!!(window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches);
var theme=Object.freeze(dark?${JSON.stringify(dark)}:${JSON.stringify(light)});
document.documentElement.classList.toggle('dark',dark);
var asset=null;var b64=${JSON.stringify(asset?.base64 ?? '')};
if(b64){var bin=atob(b64);var bytes=new Uint8Array(bin.length);for(var i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
asset=Object.freeze({name:${JSON.stringify(asset?.name ?? '')},size:bytes.length,arrayBuffer:function(){return bytes.slice().buffer},text:function(){return new TextDecoder().decode(bytes)}})}
window.vvpost=Object.freeze({params:freeze(input.params||{}),data:input.data===undefined?null:freeze(input.data),asset:asset,theme:theme,colorScheme:dark?'dark':'light'});
var last=0;
function size(){var root=document.documentElement,body=document.body;if(!root)return;var m=0;if(body){var s=getComputedStyle(body);m=(parseFloat(s.marginTop)||0)+(parseFloat(s.marginBottom)||0)}
var c=Math.max(root.getBoundingClientRect().height,body?body.scrollHeight+m:0);var h=Math.ceil(root.scrollHeight>root.clientHeight?Math.max(c,root.scrollHeight):c);
if(h===last)return;last=h;parent.postMessage({type:'vvpost-widget-size',height:h},'*')}
document.addEventListener('DOMContentLoaded',function(){size();if(typeof ResizeObserver==='function')new ResizeObserver(size).observe(document.documentElement)});
window.addEventListener('load',size);
})()`
  return [
    '<!doctype html>',
    `<html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${WIDGET_CSP}">`,
    `<style id="vvpost-theme">:root{color-scheme:light dark;${vars(light)}}@media (prefers-color-scheme:dark){:root{${vars(dark)}}}</style>`,
    `<script>${bridge}</script></head>`,
    body.trim(),
    ''
  ].join('\n')
}
