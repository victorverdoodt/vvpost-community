// Cliente do ZapNotifica (WhatsApp). Documentação da API em openapi/zapnotifica.yaml.
export function criarZapNotifica({ fetch = globalThis.fetch, url, token } = {}) {
  return {
    async enviar({ telefone, texto }) {
      const res = await fetch(`${url}/v2/envios`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-zap-token': token },
        body: JSON.stringify({ destino: telefone, mensagem: texto })
      })
      if (!res.ok) throw new Error(`ZapNotifica respondeu ${res.status}`)
      return res.json()
    }
  }
}
