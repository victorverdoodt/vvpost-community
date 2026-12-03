using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Loja.Frete;

/// <summary>Cliente da TransNorte (cotação de frete). Documentação da API em openapi/transnorte.yaml.</summary>
public class TransNorte(IHttp http, string? apiKey) : IProvedor
{
    internal static readonly string Base = Environment.GetEnvironmentVariable("TRANSNORTE_URL") ?? "https://api.transnorte.example/v2";

    public TransNorte() : this(IHttp.Padrao(), Environment.GetEnvironmentVariable("TRANSNORTE_API_KEY")) { }

    public string Nome => "transnorte";

    public Cotacao Cotar(string cepDestino, int pesoGramas)
    {
        var corpo = new JsonObject { ["cepDestino"] = cepDestino, ["pesoKg"] = pesoGramas / 1000.0 }.ToJsonString();
        var r = http.Enviar("POST", $"{Base}/cotacoes", new Dictionary<string, string> { ["content-type"] = "application/json", ["x-api-key"] = apiKey ?? "" }, corpo);
        if (!r.Ok) throw new InvalidOperationException($"TransNorte respondeu {r.Status}");
        var data = JsonNode.Parse(r.Corpo) ?? throw new JsonException("corpo vazio");
        var valor = data["valor"]!.GetValue<double>();
        return new Cotacao((int)Math.Round(valor * 100, MidpointRounding.AwayFromZero), data["prazoDiasUteis"]!.GetValue<int>(), "transnorte");
    }
}
