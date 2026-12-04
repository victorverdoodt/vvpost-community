# Plano de implementação: Agenda de consultas

**Spec**: `specs/001-agenda-consultas/spec.md`

## Resumo

API HTTP JSON sobre o módulo `node:http`, com os dados em memória. A regra de agenda fica separada do HTTP.

## Contexto técnico

**Linguagem/versão**: Node 22 (ESM) | **Dependências**: nenhuma | **Armazenamento**: memória
**Testes**: `node --test`, subindo o servidor numa porta efêmera | **Restrições**: sem dependências externas

## Estrutura

- `src/agenda.js`: profissionais, validação e regras (agendar, listar, buscar, confirmar, cancelar); lança `ErroApi`.
- `src/servidor.js`: `criarServidor()`, roteamento, leitura do corpo JSON e serialização de erros.
- `src/index.js`: sobe o servidor em `PORT` (padrão 3000).
- `test/agenda.test.js`: testes de aceite via HTTP.

## Contrato

- `GET /profissionais` → `200 { profissionais }`.
- `POST /consultas` `{ profissionalId, paciente: { nome, telefone }, inicio, duracaoMinutos? }` → `201` consulta | `400
  DADOS_INVALIDOS` | `400 DURACAO_INVALIDA` | `404 PROFISSIONAL_NAO_ENCONTRADO` | `422 FORA_DO_EXPEDIENTE` | `409 HORARIO_OCUPADO`.
- `GET /consultas?profissionalId=&data=` → `200 { consultas }` | `400 DADOS_INVALIDOS`.
- `GET /consultas/{id}` → `200` consulta | `404 CONSULTA_NAO_ENCONTRADA`.
- `POST /consultas/{id}/cancelar` `{ motivo? }` → `200` consulta | `400 DADOS_INVALIDOS` | `404
  CONSULTA_NAO_ENCONTRADA` | `409 CONSULTA_JA_CANCELADA`.
- `POST /consultas/{id}/confirmacao` → ver `specs/003-confirmar-consulta`.
- Erros: `{ erro: { codigo, mensagem } }`; demais rotas `404 ROTA_INEXISTENTE`; falhas `500 ERRO_INTERNO`.
