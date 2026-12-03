# Configuração

A Loja lê a configuração do ambiente (`src/config.js` e os clientes das transportadoras).

| Variável | Padrão | Uso |
| --- | --- | --- |
| `PORT` | `3000` | Porta HTTP da API |
| `TRANSNORTE_URL` | `https://api.transnorte.example/v2` | Base da API da TransNorte |
| `TRANSNORTE_API_KEY` | | Chave da TransNorte |
| `ENTREGAJA_URL` | `https://frete.entregaja.example` | Base da API da EntregaJá |
| `ENTREGAJA_TOKEN` | | Token da EntregaJá |
| `ZAPNOTIFICA_URL` | `https://api.zapnotifica.example` | Base da API do ZapNotifica (WhatsApp) |
| `ZAPNOTIFICA_TOKEN` | | Token do ZapNotifica, enviado no header `X-Zap-Token` |
| `PRAZO_PAGAMENTO_HORAS` | `72` | Prazo de pagamento usado pelo job `expirar-pedidos` |
