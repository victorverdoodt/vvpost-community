# erros-da-api Specification

## Purpose

Garantir que todo erro da API tenha um formato único e previsível, facilitando o tratamento pelos clientes.

## Requirements

### Requirement: Formato padrão de erro
Toda resposta de erro do sistema MUST ter o corpo `{ erro: { codigo, mensagem } }`, em que `codigo` é um identificador estável em maiúsculas e `mensagem` descreve o problema.

#### Scenario: Erro com corpo padronizado
- **WHEN** qualquer requisição resulta em erro
- **THEN** o corpo da resposta é `{ erro: { codigo, mensagem } }` com ambos os campos preenchidos

### Requirement: Rota inexistente
O sistema SHALL responder `404` com o código `ROTA_INEXISTENTE` a qualquer requisição cujo caminho ou método não corresponda a uma rota existente.

#### Scenario: Caminho desconhecido
- **WHEN** um cliente faz `GET /qualquer-coisa`
- **THEN** a resposta tem status 404 e `erro.codigo` igual a `ROTA_INEXISTENTE`

#### Scenario: Método não suportado
- **WHEN** um cliente faz `DELETE /consultas`
- **THEN** a resposta tem status 404 e `erro.codigo` igual a `ROTA_INEXISTENTE`
