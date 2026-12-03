# Permissões

O backoffice tem quatro papéis. As permissões ficam em `src/permissoes.js`.

| Papel | Pode |
| --- | --- |
| `cliente` | Criar pedidos e ver os próprios pedidos |
| `atendente` | Ver pedidos (não cancela) |
| `supervisor` | Ver pedidos e cancelar pedidos |
| `admin` | Tudo: criar, ver e cancelar pedidos e editar produtos |
