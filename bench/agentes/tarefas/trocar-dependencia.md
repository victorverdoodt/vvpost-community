Os avisos ao cliente deixam o SMS do AvisaJá e passam a ir por WhatsApp, pelo ZapNotifica. A API dele é
`POST {ZAPNOTIFICA_URL}/v2/envios` (padrão `https://api.zapnotifica.example`), com o corpo
`{ destino, mensagem }`, o token no header `X-Zap-Token` (variável `ZAPNOTIFICA_TOKEN`) e a resposta
`201 { envioId }`. Troque o cliente por `src/notificacao/zapnotifica.js`, exportando `criarZapNotifica({ fetch,
url, token })` com o mesmo `enviar({ telefone, texto })`, e tire o AvisaJá do projeto.
