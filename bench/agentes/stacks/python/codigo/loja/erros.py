class ErroApi(Exception):
    def __init__(self, status, codigo, mensagem):
        super().__init__(mensagem)
        self.status = status
        self.codigo = codigo
        self.mensagem = mensagem


def corpo_de_erro(e):
    return {"erro": {"codigo": e.codigo, "mensagem": e.mensagem}}
