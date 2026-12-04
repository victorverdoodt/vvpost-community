## Context

`agendar` em `src/agenda.js` valida o corpo e guarda `pacienteNome` na consulta, que é devolvida como está em todas as rotas. Os dados ficam em memória.

## Goals / Non-Goals

**Goals:**
- Trocar `pacienteNome` por `paciente: { nome, telefone }` na entrada e na saída.
- Validar o telefone (só dígitos, 10 ou 11).

**Non-Goals:**
- Aceitar máscaras no telefone (parênteses, hífen, `+55`) ou normalizá-las.
- Manter compatibilidade com `pacienteNome`.
- Migrar dados: não há persistência.

## Decisions

- **Telefone é texto.** Um número JSON é recusado, porque perderia zeros à esquerda. Regex `^\d{10,11}$`.
- **`pacienteNome` é rejeitado explicitamente**, mesmo com `paciente` válido, para que o cliente antigo falhe de forma clara em vez de ter o campo ignorado em silêncio.
- **`paciente` deve ser objeto simples** (não nulo, não array).
- A consulta guarda `paciente` com só `nome` e `telefone`, copiados do corpo, sem referenciar o objeto recebido.

## Risks / Trade-offs

- Mudança incompatível para clientes atuais → aceita, pedido explícito; o 400 deixa o problema visível.
- DDD não é validado, apenas a quantidade de dígitos.
