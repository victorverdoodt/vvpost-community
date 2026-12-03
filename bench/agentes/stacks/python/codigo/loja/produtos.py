# Catálogo em memória. Em produção vem do serviço de catálogo; aqui basta para a API de pedidos.
PRODUTOS = [
    {"id": "p-100", "nome": "Caneca esmaltada", "precoCentavos": 4990, "pesoGramas": 350},
    {"id": "p-200", "nome": "Garrafa térmica 1 L", "precoCentavos": 12990, "pesoGramas": 600},
    {"id": "p-300", "nome": "Kit de talheres", "precoCentavos": 7990, "pesoGramas": 420},
    {"id": "p-400", "nome": "Toalha de mesa", "precoCentavos": 8990, "pesoGramas": 800},
]


def listar_produtos():
    return [dict(p) for p in PRODUTOS]


def obter_produto(produto_id):
    for p in PRODUTOS:
        if p["id"] == produto_id:
            return dict(p)
    return None
