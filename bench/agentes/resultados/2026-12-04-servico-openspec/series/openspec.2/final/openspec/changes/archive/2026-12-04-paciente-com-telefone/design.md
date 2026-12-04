# Design

## Context

`pacienteNome` é validado em `agendar` (`src/agenda.js`) e guardado como veio na consulta; a camada HTTP só repassa o
objeto. Não há persistência, então não há migração de dados.

## Goals / Non-Goals

**Goals:**
- Trocar `pacienteNome` por `paciente: { nome, telefone }` com validação de telefone.

**Non-Goals:**
- Formatar ou normalizar telefones (máscara, DDI, `+55`), validar DDD e editar consultas existentes.

## Decisions

- **Validação só em `agendar`**: `paciente` deve ser objeto (não nulo, não array); `nome` texto não vazio após `trim`;
  `telefone` texto que casa `/^\d{10,11}$/`. Telefone numérico (JSON number) é rejeitado, pois perderia zeros à esquerda.
- **Campo antigo rejeitado explicitamente**: se o corpo tiver a chave `pacienteNome`, a resposta é `400
  DADOS_INVALIDOS`, mesmo com `paciente` válido. Sem isso o campo seria ignorado em silêncio e o cliente não saberia
  que precisa migrar.
- **Consulta guardada** com `paciente` como cópia `{ nome, telefone }` (só esses campos); as cópias devolvidas não
  expõem o objeto interno.
- **Sem normalização**: nome e telefone são guardados exatamente como enviados.

## Risks / Trade-offs

- [Quebra de clientes existentes] → mudança **BREAKING** declarada; o erro 400 deixa a falha explícita.
- [Telefone com máscara é recusado] → decisão do requisito (só dígitos); o cliente deve enviar apenas dígitos.
