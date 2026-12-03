using System.Text.Json.Nodes;
using Xunit;

namespace Loja.Tests;

public class PedidosTest
{
    private static App NovoApp(Frete.Frete? frete = null) => new(frete ?? new Apoio.FreteFixo(), () => Apoio.Agora);

    private static JsonNode Pedido(string produtoId, string cep) =>
        new JsonObject { ["itens"] = new JsonArray(new JsonObject { ["produtoId"] = produtoId }), ["cep"] = cep };

    private static string? CodigoDoErro(Resposta r) => r.Body?["erro"]?["codigo"]?.GetValue<string>();

    [Fact]
    public void PostPedidosCriaOPedidoComFreteETotal()
    {
        var frete = new Apoio.FreteFixo(1990);
        var r = NovoApp(frete).Handle("POST", "/pedidos", new JsonObject
        {
            ["itens"] = new JsonArray(new JsonObject { ["produtoId"] = "p-100", ["quantidade"] = 2 }),
            ["cep"] = "01310-100",
        });
        Assert.Equal(201, r.Status);
        Assert.Equal(9980, r.Body!["subtotalCentavos"]!.GetValue<int>());
        Assert.Equal(1990, r.Body["freteCentavos"]!.GetValue<int>());
        Assert.Equal(11970, r.Body["totalCentavos"]!.GetValue<int>());
        Assert.Equal("01310100", r.Body["cep"]!.GetValue<string>());
        Assert.Equal("aguardando_pagamento", r.Body["status"]!.GetValue<string>());
        Assert.Equal("2026-03-01T12:00:00.000Z", r.Body["criadoEm"]!.GetValue<string>());
        Assert.Equal(("01310100", 700), frete.Chamadas[0]);
    }

    [Fact]
    public void PostPedidosRecusaCepInvalido()
    {
        var r = NovoApp().Handle("POST", "/pedidos", Pedido("p-100", "123"));
        Assert.Equal(400, r.Status);
        Assert.Equal("CEP_INVALIDO", CodigoDoErro(r));
    }

    [Fact]
    public void PostPedidosRecusaPedidoSemItens()
    {
        var r = NovoApp().Handle("POST", "/pedidos", new JsonObject { ["itens"] = new JsonArray(), ["cep"] = "01310100" });
        Assert.Equal(400, r.Status);
        Assert.Equal("ITENS_OBRIGATORIOS", CodigoDoErro(r));
    }

    [Fact]
    public void PostPedidosRecusaProdutoInexistente()
    {
        Assert.Equal(422, NovoApp().Handle("POST", "/pedidos", Pedido("p-999", "01310100")).Status);
    }

    [Fact]
    public void GetPedidosFiltraPorStatus()
    {
        var app = NovoApp();
        var a = app.Handle("POST", "/pedidos", Pedido("p-100", "01310100"));
        app.Handle("POST", "/pedidos", Pedido("p-200", "01310100"));
        app.Handle("POST", $"/pedidos/{a.Body!["id"]}/cancelamento", new JsonObject { ["motivo"] = "desistiu" });
        var pedidos = app.Handle("GET", "/pedidos?status=cancelado").Body!["pedidos"]!.AsArray();
        Assert.Single(pedidos);
        Assert.Equal("desistiu", pedidos[0]!["motivoCancelamento"]!.GetValue<string>());
    }

    [Fact]
    public void GetPedidoDevolve404ParaPedidoQueNaoExiste()
    {
        var r = NovoApp().Handle("GET", "/pedidos/ped-1");
        Assert.Equal(404, r.Status);
        Assert.Equal("PEDIDO_NAO_ENCONTRADO", CodigoDoErro(r));
    }

    [Fact]
    public void FreteForaViraServicoIndisponivel()
    {
        var r = NovoApp(new Frete.Frete([])).Handle("POST", "/pedidos", Pedido("p-100", "01310100"));
        Assert.Equal(503, r.Status);
        Assert.Equal("FRETE_INDISPONIVEL", CodigoDoErro(r));
    }

    [Fact]
    public void RotaQueNaoExisteE404()
    {
        Assert.Equal("ROTA_INEXISTENTE", CodigoDoErro(NovoApp().Handle("DELETE", "/pedidos")));
    }
}
