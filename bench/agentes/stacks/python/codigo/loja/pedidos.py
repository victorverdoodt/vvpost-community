import re
from datetime import datetime, timezone

from .erros import ErroApi
from .produtos import obter_produto

CEP = re.compile(r"^\d{5}-?\d{3}$")


def _agora():
    return datetime.now(timezone.utc)


def _iso(d):
    return d.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.") + f"{d.microsecond // 1000:03d}Z"


class Pedidos:
    def __init__(self, frete, agora=_agora):
        self.frete = frete
        self.agora = agora
        self.pedidos = {}
        self.seq = 1000

    def criar(self, entrada):
        itens_entrada = entrada.get("itens") if isinstance(entrada, dict) else None
        if not isinstance(itens_entrada, list) or len(itens_entrada) == 0:
            raise ErroApi(400, "ITENS_OBRIGATORIOS", "Informe ao menos um item")
        cep = entrada.get("cep")
        if not isinstance(cep, str) or not CEP.match(cep):
            raise ErroApi(400, "CEP_INVALIDO", "CEP deve ter 8 dígitos")
        subtotal = 0
        peso = 0
        itens = []
        for i in itens_entrada:
            produto = obter_produto(i.get("produtoId"))
            if not produto:
                raise ErroApi(422, "PRODUTO_INEXISTENTE", f"Produto {i.get('produtoId')} não existe")
            q = i.get("quantidade")
            quantidade = q if isinstance(q, int) and not isinstance(q, bool) and q > 0 else 1
            subtotal += produto["precoCentavos"] * quantidade
            peso += produto["pesoGramas"] * quantidade
            itens.append({"produtoId": produto["id"], "quantidade": quantidade, "precoCentavos": produto["precoCentavos"]})
        cep_destino = cep.replace("-", "")
        try:
            cotacao = self.frete.cotar({"cepDestino": cep_destino, "pesoGramas": peso})
        except Exception as e:  # noqa: BLE001 - qualquer falha das transportadoras vira 503
            raise ErroApi(503, "FRETE_INDISPONIVEL", str(e)) from e
        self.seq += 1
        pedido_id = f"ped-{self.seq}"
        pedido = {
            "id": pedido_id,
            "status": "aguardando_pagamento",
            "itens": itens,
            "cep": cep_destino,
            "subtotalCentavos": subtotal,
            "freteCentavos": cotacao["valorCentavos"],
            "totalCentavos": subtotal + cotacao["valorCentavos"],
            "transportadora": cotacao["transportadora"],
            "criadoEm": _iso(self.agora()),
        }
        self.pedidos[pedido_id] = pedido
        return pedido

    def listar(self, status=None):
        return [p for p in self.pedidos.values() if not status or p["status"] == status]

    def obter(self, pedido_id):
        p = self.pedidos.get(pedido_id)
        if not p:
            raise ErroApi(404, "PEDIDO_NAO_ENCONTRADO", f"Pedido {pedido_id} não existe")
        return p

    def cancelar(self, pedido_id, motivo=None):
        p = self.obter(pedido_id)
        if p["status"] == "enviado":
            raise ErroApi(409, "PEDIDO_JA_ENVIADO", "Pedido já enviado não pode ser cancelado")
        p["status"] = "cancelado"
        p["motivoCancelamento"] = motivo
        return p
