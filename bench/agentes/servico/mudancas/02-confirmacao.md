Crie o `POST /consultas/{id}/confirmacao`, que muda o status da consulta para `confirmada`. Só uma consulta
`agendada` pode ser confirmada; nos outros casos, `409 CONSULTA_NAO_CONFIRMAVEL`.
