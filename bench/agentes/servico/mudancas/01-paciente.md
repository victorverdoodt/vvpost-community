O `pacienteNome` da consulta vira `paciente: { nome, telefone }`, na entrada do `POST /consultas` e na
consulta devolvida. O telefone é obrigatório, só dígitos, com 10 ou 11 dígitos. O campo antigo deixa de ser
aceito (`400 DADOS_INVALIDOS`).
