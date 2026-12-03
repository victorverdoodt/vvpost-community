import unittest

from loja.app import App
from tests.apoio import FreteFixo, agora_fixo


def novo_app(frete=None):
    return App(frete=frete or FreteFixo(), agora=agora_fixo)


class PedidosTest(unittest.TestCase):
    def test_post_pedidos_cria_o_pedido_com_frete_e_total(self):
        frete = FreteFixo(valor_centavos=1990)
        status, body = novo_app(frete).handle("POST", "/pedidos", {"itens": [{"produtoId": "p-100", "quantidade": 2}], "cep": "01310-100"})
        self.assertEqual(status, 201)
        self.assertEqual(body["subtotalCentavos"], 9980)
        self.assertEqual(body["freteCentavos"], 1990)
        self.assertEqual(body["totalCentavos"], 11970)
        self.assertEqual(body["cep"], "01310100")
        self.assertEqual(body["status"], "aguardando_pagamento")
        self.assertEqual(frete.chamadas[0], {"cepDestino": "01310100", "pesoGramas": 700})

    def test_post_pedidos_recusa_cep_invalido(self):
        status, body = novo_app().handle("POST", "/pedidos", {"itens": [{"produtoId": "p-100"}], "cep": "123"})
        self.assertEqual(status, 400)
        self.assertEqual(body["erro"]["codigo"], "CEP_INVALIDO")

    def test_post_pedidos_recusa_pedido_sem_itens(self):
        status, body = novo_app().handle("POST", "/pedidos", {"itens": [], "cep": "01310100"})
        self.assertEqual(status, 400)
        self.assertEqual(body["erro"]["codigo"], "ITENS_OBRIGATORIOS")

    def test_post_pedidos_recusa_produto_inexistente(self):
        status, _ = novo_app().handle("POST", "/pedidos", {"itens": [{"produtoId": "p-999"}], "cep": "01310100"})
        self.assertEqual(status, 422)

    def test_get_pedidos_filtra_por_status(self):
        app = novo_app()
        _, a = app.handle("POST", "/pedidos", {"itens": [{"produtoId": "p-100"}], "cep": "01310100"})
        app.handle("POST", "/pedidos", {"itens": [{"produtoId": "p-200"}], "cep": "01310100"})
        app.handle("POST", f"/pedidos/{a['id']}/cancelamento", {"motivo": "desistiu"})
        _, body = app.handle("GET", "/pedidos?status=cancelado")
        self.assertEqual(len(body["pedidos"]), 1)
        self.assertEqual(body["pedidos"][0]["motivoCancelamento"], "desistiu")

    def test_get_pedido_devolve_404_para_pedido_que_nao_existe(self):
        status, body = novo_app().handle("GET", "/pedidos/ped-1")
        self.assertEqual(status, 404)
        self.assertEqual(body["erro"]["codigo"], "PEDIDO_NAO_ENCONTRADO")

    def test_post_pedidos_devolve_503_quando_nenhuma_transportadora_cota(self):
        class Fora:
            def cotar(self, pedido):
                raise RuntimeError("fora do ar")

        status, body = novo_app(Fora()).handle("POST", "/pedidos", {"itens": [{"produtoId": "p-100"}], "cep": "01310100"})
        self.assertEqual(status, 503)
        self.assertEqual(body["erro"]["codigo"], "FRETE_INDISPONIVEL")


if __name__ == "__main__":
    unittest.main()
