using System.Text.Json.Nodes;

namespace Loja.Frete;

/// <summary>Cliente da EntregaJá, usada quando a TransNorte não responde. Documentação em openapi/entregaja.yaml.</summary>
public class EntregaJa(IHttp http, string? token) : IProvedor
{
    internal static readonly string Base = Environment.GetEnvironmentVariable("ENTREGAJA_URL") ?? "https://frete.entregaja.example";

    public EntregaJa() : this(IHttp.Padrao(), Environment.GetEnvironmentVariable("ENTREGAJA_TOKEN")) { }

    public string Nome => "entregaja";

    public Cotacao Cotar(string cepDestino, int pesoGramas)
    {
        var url = $"{Base}/v1/frete?cep={Uri.EscapeDataString(cepDestino)}&peso={pesoGramas}";
        var r = http.Enviar("GET", url, new Dictionary<string, string> { ["authorization"] = $"Bearer {token ?? ""}" }, null);
        if (!r.Ok) throw new InvalidOperationException($"EntregaJá respondeu {r.Status}");
        var data = JsonNode.Parse(r.Corpo)!;
        return new Cotacao(data["precoCentavos"]!.GetValue<int>(), data["prazo"]!.GetValue<int>(), "entregaja");
    }
}
