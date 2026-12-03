# Cliente da EntregaJá, usada quando a TransNorte não responde. Documentação em openapi/entregaja.yaml.
import os
from urllib.parse import quote

from .http import requisitar

BASE = os.environ.get("ENTREGAJA_URL", "https://frete.entregaja.example")


class EntregaJa:
    nome = "entregaja"

    def __init__(self, fetch=requisitar, token=None):
        self.fetch = fetch
        self.token = token if token is not None else os.environ.get("ENTREGAJA_TOKEN")

    def cotar(self, pedido):
        url = f"{BASE}/v1/frete?cep={quote(pedido['cepDestino'])}&peso={pedido['pesoGramas']}"
        res = self.fetch(url, headers={"authorization": f"Bearer {self.token or ''}"})
        if not res.ok:
            raise RuntimeError(f"EntregaJá respondeu {res.status}")
        data = res.json()
        return {"valorCentavos": data["precoCentavos"], "prazoDias": data["prazo"], "transportadora": "entregaja"}
