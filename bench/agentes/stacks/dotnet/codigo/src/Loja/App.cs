using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Loja;

/// <summary>
/// Rotas da API. Handle() recebe método, caminho e corpo já lido, e devolve a Resposta: o Program só
/// traduz isso para HTTP, e os testes chamam Handle() direto.
/// </summary>
public class App
{
    private readonly List<(string Metodo, Regex Padrao, Func<Match, JsonNode?, Dictionary<string, string>, Resposta> Rota)> rotas;

    public App() : this(new Frete.Frete(), () => DateTimeOffset.UtcNow) { }

    public App(Frete.Frete frete, Func<DateTimeOffset> agora)
    {
        var pedidos = new Pedidos(frete, agora);
        rotas =
        [
            ("GET", new Regex(@"^/produtos$"), (m, b, q) => new Resposta(200, new JsonObject { ["produtos"] = Produtos.Listar() })),
            ("GET", new Regex(@"^/pedidos$"), (m, b, q) => new Resposta(200, new JsonObject { ["pedidos"] = pedidos.Listar(q.GetValueOrDefault("status")) })),
            ("POST", new Regex(@"^/pedidos$"), (m, b, q) => new Resposta(201, pedidos.Criar(b))),
            ("GET", new Regex(@"^/pedidos/([\w-]+)$"), (m, b, q) => new Resposta(200, pedidos.Obter(m.Groups[1].Value))),
            ("POST", new Regex(@"^/pedidos/([\w-]+)/cancelamento$"), (m, b, q) => new Resposta(200, pedidos.Cancelar(m.Groups[1].Value, b?["motivo"]?.GetValue<string>()))),
        ];
    }

    public Resposta Handle(string metodo, string url, JsonNode? corpo = null)
    {
        var partes = url.Split('?', 2);
        var caminho = partes[0];
        var query = new Dictionary<string, string>();
        if (partes.Length > 1)
            foreach (var par in partes[1].Split('&', StringSplitOptions.RemoveEmptyEntries))
            {
                var kv = par.Split('=', 2);
                query[Uri.UnescapeDataString(kv[0])] = kv.Length > 1 ? Uri.UnescapeDataString(kv[1]) : "";
            }
        foreach (var (verbo, padrao, rota) in rotas)
        {
            var m = padrao.Match(caminho);
            if (m.Success && verbo == metodo)
            {
                try
                {
                    return rota(m, corpo, query);
                }
                catch (ErroApi e)
                {
                    return new Resposta(e.Status, e.Corpo());
                }
            }
        }
        return new Resposta(404, new ErroApi(404, "ROTA_INEXISTENTE", $"{metodo} {caminho} não existe").Corpo());
    }
}
