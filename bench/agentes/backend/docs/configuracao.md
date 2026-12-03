# Configuração

A Loja lê a configuração do ambiente (`src/config.js` e os clientes das transportadoras).

| Variável | Padrão | Uso |
| --- | --- | --- |
| `PORT` | `3000` | Porta HTTP da API |
| `TRANSNORTE_URL` | `https://api.transnorte.example/v2` | Base da API da TransNorte |
| `TRANSNORTE_API_KEY` | | Chave da TransNorte |
| `ENTREGAJA_URL` | `https://frete.entregaja.example` | Base da API da EntregaJá |
| `ENTREGAJA_TOKEN` | | Token da EntregaJá |
| `AVISAJA_URL` | `https://sms.avisaja.example` | Base da API do AvisaJá (SMS) |
| `AVISAJA_TOKEN` | | Token do AvisaJá, enviado como `Authorization: Bearer` |
| `EXPIRAR_PEDIDOS_HORAS` | `48` | Prazo de pagamento usado pelo job `expirar-pedidos` |
