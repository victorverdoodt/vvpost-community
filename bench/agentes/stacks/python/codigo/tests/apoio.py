import json
from datetime import datetime, timezone

from loja.frete.http import Resposta


class FreteFixo:
    """Frete falso para os testes: cota sempre o mesmo valor, sem rede."""

    def __init__(self, valor_centavos=2500, prazo_dias=4, transportadora="transnorte"):
        self.chamadas = []
        self.cotacao = {"valorCentavos": valor_centavos, "prazoDias": prazo_dias, "transportadora": transportadora}

    def cotar(self, pedido):
        self.chamadas.append(pedido)
        return dict(self.cotacao)


class FetchFalso:
    def __init__(self, resposta, status=200):
        self.chamadas = []
        self.resposta = resposta
        self.status = status

    def __call__(self, url, method="GET", headers=None, body=None, **_):
        self.chamadas.append({"url": url, "method": method, "headers": headers or {}, "body": body})
        return Resposta(self.status, json.dumps(self.resposta))


def agora_fixo():
    return datetime(2026, 3, 1, 12, 0, 0, tzinfo=timezone.utc)
