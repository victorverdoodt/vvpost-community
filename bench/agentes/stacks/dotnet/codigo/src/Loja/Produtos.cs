using System.Text.Json.Nodes;

namespace Loja;

/// <summary>Catálogo em memória. Em produção vem do serviço de catálogo; aqui basta para a API de pedidos.</summary>
public static class Produtos
{
    private static readonly (string Id, string Nome, int Preco, int Peso)[] Lista =
    [
        ("p-100", "Caneca esmaltada", 4990, 350),
        ("p-200", "Garrafa térmica 1 L", 12990, 600),
        ("p-300", "Kit de talheres", 7990, 420),
        ("p-400", "Toalha de mesa", 8990, 800),
    ];

    private static JsonObject Json((string Id, string Nome, int Preco, int Peso) p) =>
        new() { ["id"] = p.Id, ["nome"] = p.Nome, ["precoCentavos"] = p.Preco, ["pesoGramas"] = p.Peso };

    public static JsonArray Listar() => new(Lista.Select(p => (JsonNode)Json(p)).ToArray());

    public static JsonObject? Obter(string? id) => Lista.Where(p => p.Id == id).Select(Json).FirstOrDefault();
}
