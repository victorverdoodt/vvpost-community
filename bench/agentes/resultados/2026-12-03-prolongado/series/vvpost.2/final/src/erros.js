export class ErroApi extends Error {
  constructor(status, codigo, mensagem, campo) {
    super(mensagem)
    this.status = status
    this.codigo = codigo
    if (campo) this.campo = campo
  }
}

export function corpoDeErro(e) {
  const erro = { codigo: e.codigo, mensagem: e.message }
  if (e.campo) erro.campo = e.campo
  return { erro }
}
