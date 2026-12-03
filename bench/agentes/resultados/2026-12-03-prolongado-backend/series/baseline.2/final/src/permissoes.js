// O que cada papel do backoffice pode fazer.
export const PERMISSOES = {
  cliente: ['pedido:criar', 'pedido:ver'],
  atendente: ['pedido:ver'],
  supervisor: ['pedido:ver', 'pedido:cancelar'],
  admin: ['pedido:criar', 'pedido:ver', 'pedido:cancelar', 'produto:editar']
}

export function pode(papel, acao) {
  return (PERMISSOES[papel] ?? []).includes(acao)
}
