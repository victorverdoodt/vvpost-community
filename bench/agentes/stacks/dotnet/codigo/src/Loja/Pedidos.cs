using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Loja.Frete;

namespace Loja;

public partial class Pedidos(Frete.Frete frete, Func<DateTimeOffset> agora)
{
    [GeneratedRegex(@"^\d{5}-?\d{3}$")]
    private static partial Regex Cep();

    private readonly Dictionary<string, JsonObject> pedidos = [];
    private readonly Lock trava = new();
    private int seq = 1000;

    public JsonObject Criar(JsonNode? entrada)
    {
        lock (trava)
        {
            if (entrada?["itens"] is not JsonArray lista || lista.Count == 0)
                throw new ErroApi(400, "ITENS_OBRIGATORIOS", "Informe ao menos um item");
            var cep = entrada["cep"] is JsonValue v && v.TryGetValue<string>(out var s) ? s : null;
            if (cep is null || !Cep().IsMatch(cep))
                throw new ErroApi(400, "CEP_INVALIDO", "CEP deve ter 8 dígitos");
            int subtotal = 0, peso = 0;
            var itens = new JsonArray();
            foreach (var i in lista)
            {
                var produtoId = i?["produtoId"]?.GetValue<string>();
                var produto = Produtos.Obter(produtoId) ?? throw new ErroApi(422, "PRODUTO_INEXISTENTE", $"Produto {produtoId} não existe");
                var quantidade = i?["quantidade"] is JsonValue q && q.TryGetValue<int>(out var n) && n > 0 ? n : 1;
                var preco = produto["precoCentavos"]!.GetValue<int>();
                subtotal += preco * quantidade;
                peso += produto["pesoGramas"]!.GetValue<int>() * quantidade;
                itens.Add(new JsonObject { ["produtoId"] = produtoId, ["quantidade"] = quantidade, ["precoCentavos"] = preco });
            }
            var cepDestino = cep.Replace("-", "");
            Cotacao cotacao;
            try
            {
                cotacao = frete.Cotar(cepDestino, peso);
            }
            catch (Exception e) when (e is not ErroApi)
            {
                throw new ErroApi(503, "FRETE_INDISPONIVEL", e.Message);
            }
            var id = $"ped-{++seq}";
            var pedido = new JsonObject
            {
                ["id"] = id,
                ["status"] = "aguardando_pagamento",
                ["itens"] = itens,
                ["cep"] = cepDestino,
                ["subtotalCentavos"] = subtotal,
                ["freteCentavos"] = cotacao.ValorCentavos,
                ["totalCentavos"] = subtotal + cotacao.ValorCentavos,
                ["transportadora"] = cotacao.Transportadora,
                ["criadoEm"] = agora().UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'"),
            };
            pedidos[id] = pedido;
            return pedido;
        }
    }

    public JsonArray Listar(string? status)
    {
        lock (trava)
            return new JsonArray(pedidos.Values.Where(p => status is null || p["status"]!.GetValue<string>() == status).Select(p => p.DeepClone()).ToArray());
    }

    public JsonObject Obter(string id)
    {
        lock (trava)
            return pedidos.TryGetValue(id, out var p) ? p : throw new ErroApi(404, "PEDIDO_NAO_ENCONTRADO", $"Pedido {id} não existe");
    }

    public JsonObject Cancelar(string id, string? motivo)
    {
        lock (trava)
        {
            var p = Obter(id);
            if (p["status"]!.GetValue<string>() == "enviado")
                throw new ErroApi(409, "PEDIDO_JA_ENVIADO", "Pedido já enviado não pode ser cancelado");
            p["status"] = "cancelado";
            p["motivoCancelamento"] = motivo;
            return p;
        }
    }
}
