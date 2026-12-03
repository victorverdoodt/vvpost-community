from .entregaja import EntregaJa
from .transnorte import TransNorte


class Frete:
    """Cota com a TransNorte e, se ela falhar, com a EntregaJá."""

    def __init__(self, provedores=None):
        self.provedores = provedores if provedores is not None else [TransNorte(), EntregaJa()]

    def cotar(self, pedido):
        falhas = []
        for p in self.provedores:
            try:
                return p.cotar(pedido)
            except Exception as e:  # noqa: BLE001 - tenta a próxima transportadora
                falhas.append(f"{p.nome}: {e}")
        raise RuntimeError(f"Nenhuma transportadora cotou o frete ({'; '.join(falhas)})")
