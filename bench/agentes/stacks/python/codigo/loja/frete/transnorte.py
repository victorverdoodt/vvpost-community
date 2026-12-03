# Cliente da TransNorte (cotação de frete). Documentação da API em openapi/transnorte.yaml.
import json
import os

from .http import requisitar

BASE = os.environ.get("TRANSNORTE_URL", "https://api.transnorte.example/v2")


class TransNorte:
    nome = "transnorte"

    def __init__(self, fetch=requisitar, api_key=None):
        self.fetch = fetch
        self.api_key = api_key if api_key is not None else os.environ.get("TRANSNORTE_API_KEY")

    def cotar(self, pedido):
        res = self.fetch(
            f"{BASE}/cotacoes",
            method="POST",
            headers={"content-type": "application/json", "x-api-key": self.api_key or ""},
            body=json.dumps({"cepDestino": pedido["cepDestino"], "pesoKg": pedido["pesoGramas"] / 1000}),
        )
        if not res.ok:
            raise RuntimeError(f"TransNorte respondeu {res.status}")
        data = res.json()
        return {"valorCentavos": round(data["valor"] * 100), "prazoDias": data["prazoDiasUteis"], "transportadora": "transnorte"}
