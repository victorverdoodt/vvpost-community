Todos os serviços da clínica passam a autenticar por `Authorization: Bearer <chave>` no lugar do header
`X-Api-Key`, que deixa de ser aceito. A chave continua a mesma (`API_KEY`) e a falta dela continua sendo 401
`NAO_AUTENTICADO`.
