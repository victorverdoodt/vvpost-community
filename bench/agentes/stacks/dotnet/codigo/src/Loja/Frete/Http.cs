using System.Text;

namespace Loja.Frete;

/// <summary>O fetch dos clientes das transportadoras: devolve status e corpo, sem lançar em 4xx/5xx.</summary>
public interface IHttp
{
    record Resposta(int Status, string Corpo)
    {
        public bool Ok => Status is >= 200 and < 300;
    }

    Resposta Enviar(string metodo, string url, IDictionary<string, string> headers, string? corpo);

    static IHttp Padrao() => new HttpPadrao();
}

internal sealed class HttpPadrao : IHttp
{
    private static readonly HttpClient Cliente = new() { Timeout = TimeSpan.FromSeconds(10) };

    public IHttp.Resposta Enviar(string metodo, string url, IDictionary<string, string> headers, string? corpo)
    {
        using var req = new HttpRequestMessage(new HttpMethod(metodo), url);
        if (corpo is not null) req.Content = new StringContent(corpo, Encoding.UTF8, "application/json");
        foreach (var (k, v) in headers)
            if (!k.Equals("content-type", StringComparison.OrdinalIgnoreCase)) req.Headers.TryAddWithoutValidation(k, v);
        using var r = Cliente.Send(req);
        return new IHttp.Resposta((int)r.StatusCode, new StreamReader(r.Content.ReadAsStream()).ReadToEnd());
    }
}
