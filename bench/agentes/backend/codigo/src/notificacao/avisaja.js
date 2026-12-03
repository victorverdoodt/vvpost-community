// Cliente do AvisaJá (SMS). Documentação da API em openapi/avisaja.yaml.
export function criarAvisaJa({ fetch = globalThis.fetch, url, token } = {}) {
  return {
    async enviar({ telefone, texto }) {
      const res = await fetch(`${url}/v1/mensagens`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ numero: telefone, texto })
      })
      if (!res.ok) throw new Error(`AvisaJá respondeu ${res.status}`)
      return res.json()
    }
  }
}
