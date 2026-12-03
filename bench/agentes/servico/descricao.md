Crie do zero, neste repositório, a API da Agenda de consultas de uma clínica. Node 22 sem dependências
externas: `npm start` sobe o servidor HTTP na porta `PORT` (padrão 3000) e `npm test` roda os testes com
`node --test`. Os dados ficam em memória.

- `GET /profissionais` devolve `{ profissionais: [{ id, nome, especialidade }] }`, com os dois profissionais
  da clínica: `p-1`, Dra. Ana Souza, obstetrícia; e `p-2`, Dr. Bruno Lima, nutrição.
- `POST /consultas` recebe `{ profissionalId, pacienteNome, inicio, duracaoMin }` (`inicio` em ISO 8601 com
  fuso; `duracaoMin` opcional, padrão 30) e devolve `201` com a consulta `{ id, profissionalId, pacienteNome,
  inicio, duracaoMin, status: "agendada" }`. Erros: `400 DADOS_INVALIDOS`, `404 PROFISSIONAL_NAO_ENCONTRADO`
  e `409 HORARIO_OCUPADO` quando o horário sobrepõe outra consulta não cancelada do mesmo profissional.
- `GET /consultas` lista as consultas em `{ consultas }`, com os filtros opcionais `profissionalId` e `data`
  (`AAAA-MM-DD`, o dia do início no horário de Brasília).
- `GET /consultas/{id}` devolve a consulta, ou `404 CONSULTA_NAO_ENCONTRADA`.
- `POST /consultas/{id}/cancelamento` recebe `{ motivo }` (opcional) e devolve a consulta com `status:
  "cancelada"` e `motivoCancelamento`; uma consulta já cancelada responde `409 CONSULTA_JA_CANCELADA`.
- Todo erro tem o corpo `{ erro: { codigo, mensagem } }`, e uma rota que não existe responde `404
  ROTA_INEXISTENTE`.
