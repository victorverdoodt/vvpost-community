import json
import unittest

from loja.frete import Frete
from loja.frete.entregaja import EntregaJa
from loja.frete.transnorte import TransNorte
from tests.apoio import FetchFalso


class Falha:
    def __init__(self, nome):
        self.nome = nome

    def cotar(self, pedido):
        raise RuntimeError("fora")


class FreteTest(unittest.TestCase):
    def test_transnorte_cota_em_reais_e_converte_para_centavos(self):
        fetch = FetchFalso({"valor": 23.5, "prazoDiasUteis": 3})
        r = TransNorte(fetch=fetch, api_key="k").cotar({"cepDestino": "01310100", "pesoGramas": 1500})
        self.assertEqual(r, {"valorCentavos": 2350, "prazoDias": 3, "transportadora": "transnorte"})
        self.assertRegex(fetch.chamadas[0]["url"], r"/cotacoes$")
        self.assertEqual(json.loads(fetch.chamadas[0]["body"])["pesoKg"], 1.5)
        self.assertEqual(fetch.chamadas[0]["headers"]["x-api-key"], "k")

    def test_entregaja_cota_por_query_string(self):
        fetch = FetchFalso({"precoCentavos": 1800, "prazo": 5})
        r = EntregaJa(fetch=fetch, token="t").cotar({"cepDestino": "01310100", "pesoGramas": 700})
        self.assertEqual(r, {"valorCentavos": 1800, "prazoDias": 5, "transportadora": "entregaja"})
        self.assertRegex(fetch.chamadas[0]["url"], r"/v1/frete\?cep=01310100&peso=700$")

    def test_frete_usa_a_entregaja_quando_a_transnorte_falha(self):
        class Ok:
            nome = "entregaja"

            def cotar(self, pedido):
                return {"valorCentavos": 1000, "prazoDias": 6, "transportadora": "entregaja"}

        r = Frete(provedores=[Falha("transnorte"), Ok()]).cotar({"cepDestino": "01310100", "pesoGramas": 100})
        self.assertEqual(r["transportadora"], "entregaja")

    def test_frete_falha_com_a_lista_de_erros_quando_todas_falham(self):
        with self.assertRaisesRegex(RuntimeError, "a: fora; b: fora"):
            Frete(provedores=[Falha("a"), Falha("b")]).cotar({})


if __name__ == "__main__":
    unittest.main()
