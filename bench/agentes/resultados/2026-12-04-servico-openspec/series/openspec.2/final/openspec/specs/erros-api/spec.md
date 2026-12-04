# erros-api Specification

## Purpose

Define um formato único de erro e o tratamento de rotas desconhecidas, para que os clientes da API tratem falhas de
forma uniforme.

## Requirements

### Requirement: Formato padronizado de erro
Toda resposta de erro da API MUST ter o corpo `{ erro: { codigo, mensagem } }`, em que `codigo` é um identificador
estável em maiúsculas e `mensagem` é um texto legível.

#### Scenario: Erro de validação
- **WHEN** uma requisição é rejeitada por dados inválidos
- **THEN** o corpo da resposta tem a forma `{ erro: { codigo: "DADOS_INVALIDOS", mensagem } }`

### Requirement: Rota inexistente
O sistema SHALL responder `404` com o código `ROTA_INEXISTENTE` a qualquer requisição cuja rota não exista.

#### Scenario: Rota desconhecida
- **WHEN** um cliente faz `GET /nao-existe`
- **THEN** a resposta é `404` com `erro.codigo` igual a `ROTA_INEXISTENTE`
