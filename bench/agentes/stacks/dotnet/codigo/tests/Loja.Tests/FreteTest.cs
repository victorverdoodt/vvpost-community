using Loja.Frete;
using Xunit;

namespace Loja.Tests;

public class FreteTest
{
    private sealed class Provedor(string nome, Cotacao? cotacao = null) : IProvedor
    {
        public string Nome => nome;
        public Cotacao Cotar(string cep, int peso) => cotacao ?? throw new InvalidOperationException("fora");
    }

    [Fact]
    public void TransNorteCotaEmReaisEConverteParaCentavos()
    {
        var http = new Apoio.HttpFalso("{\"valor\": 23.5, \"prazoDiasUteis\": 3}");
        var r = new TransNorte(http, "k").Cotar("01310100", 1500);
        Assert.Equal(new Cotacao(2350, 3, "transnorte"), r);
        Assert.EndsWith("/cotacoes", http.Chamadas[0].Url);
        Assert.Contains("\"pesoKg\":1.5", http.Chamadas[0].Corpo);
        Assert.Equal("k", http.Chamadas[0].Headers["x-api-key"]);
    }

    [Fact]
    public void EntregaJaCotaPorQueryString()
    {
        var http = new Apoio.HttpFalso("{\"precoCentavos\": 1800, \"prazo\": 5}");
        var r = new EntregaJa(http, "t").Cotar("01310100", 700);
        Assert.Equal(new Cotacao(1800, 5, "entregaja"), r);
        Assert.EndsWith("/v1/frete?cep=01310100&peso=700", http.Chamadas[0].Url);
    }

    [Fact]
    public void FreteUsaAEntregaJaQuandoATransNorteFalha()
    {
        var frete = new Frete.Frete([new Provedor("transnorte"), new Provedor("entregaja", new Cotacao(1000, 6, "entregaja"))]);
        Assert.Equal("entregaja", frete.Cotar("01310100", 100).Transportadora);
    }

    [Fact]
    public void FreteFalhaComAListaDeErrosQuandoTodasFalham()
    {
        var e = Assert.Throws<InvalidOperationException>(() => new Frete.Frete([new Provedor("a"), new Provedor("b")]).Cotar("01310100", 100));
        Assert.Contains("a: fora; b: fora", e.Message);
    }
}
