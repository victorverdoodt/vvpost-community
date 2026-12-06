O time de produto quer um resumo do perfil. Crie o endpoint `GET /api/profiles/{username}/stats`, que responde

```json
{ "stats": { "articlesCount": 2, "favoritesReceived": 3 } }
```

com quantos artigos a pessoa publicou e quantos favoritos esses artigos receberam no total. O endpoint é público
(funciona com e sem login) e responde 404 quando o usuário não existe.

Deixe o projeto compilando e a descrição da API atualizada com o endpoint novo. Não quebre o que já funciona.
