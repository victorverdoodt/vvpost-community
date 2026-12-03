import re
from urllib.parse import parse_qs, urlsplit

from .erros import ErroApi, corpo_de_erro
from .frete import Frete
from .pedidos import Pedidos
from .produtos import listar_produtos


class App:
    """Rotas da API. handle() recebe método, caminho e corpo já lido, e devolve (status, corpo):
    o server.py só traduz isso para HTTP, e os testes chamam handle() direto."""

    def __init__(self, frete=None, agora=None):
        self.pedidos = Pedidos(frete or Frete(), **({"agora": agora} if agora else {}))
        self.rotas = [
            ("GET", re.compile(r"^/produtos$"), lambda m, b, q: (200, {"produtos": listar_produtos()})),
            ("GET", re.compile(r"^/pedidos$"), lambda m, b, q: (200, {"pedidos": self.pedidos.listar(q.get("status"))})),
            ("POST", re.compile(r"^/pedidos$"), lambda m, b, q: (201, self.pedidos.criar(b))),
            ("GET", re.compile(r"^/pedidos/([\w-]+)$"), lambda m, b, q: (200, self.pedidos.obter(m.group(1)))),
            ("POST", re.compile(r"^/pedidos/([\w-]+)/cancelamento$"), lambda m, b, q: (200, self.pedidos.cancelar(m.group(1), (b or {}).get("motivo")))),
        ]

    def handle(self, method, url, body=None):
        partes = urlsplit(url)
        query = {k: v[0] for k, v in parse_qs(partes.query).items()}
        for verbo, padrao, fn in self.rotas:
            m = padrao.match(partes.path)
            if m and verbo == method:
                try:
                    return fn(m, body, query)
                except ErroApi as e:
                    return e.status, corpo_de_erro(e)
        return 404, corpo_de_erro(ErroApi(404, "ROTA_INEXISTENTE", f"{method} {partes.path} não existe"))
