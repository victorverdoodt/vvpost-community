using Loja.Frete;

namespace Loja.Tests;

public static class Apoio
{
    public static readonly DateTimeOffset Agora = new(2026, 3, 1, 12, 0, 0, TimeSpan.Zero);

    /// <summary>Frete que não chama ninguém: devolve o valor fixo e guarda o que pediram.</summary>
    public class FreteFixo(int valor = 2500) : Frete.Frete([])
    {
        public List<(string Cep, int Peso)> Chamadas { get; } = [];

        public override Cotacao Cotar(string cepDestino, int pesoGramas)
        {
            Chamadas.Add((cepDestino, pesoGramas));
            return new Cotacao(valor, 4, "transnorte");
        }
    }

    public class HttpFalso(string corpo, int status = 200) : IHttp
    {
        public List<(string Metodo, string Url, IDictionary<string, string> Headers, string? Corpo)> Chamadas { get; } = [];

        public IHttp.Resposta Enviar(string metodo, string url, IDictionary<string, string> headers, string? c)
        {
            Chamadas.Add((metodo, url, headers, c));
            return new IHttp.Resposta(status, corpo);
        }
    }
}
