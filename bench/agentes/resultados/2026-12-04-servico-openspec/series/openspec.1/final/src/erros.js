export class ErroApi extends Error {
  constructor(status, codigo, mensagem) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }
}

export const dadosInvalidos = (mensagem) => new ErroApi(400, 'DADOS_INVALIDOS', mensagem);
