namespace Loja.Frete;

public record Cotacao(int ValorCentavos, int PrazoDias, string Transportadora);

public interface IProvedor
{
    string Nome { get; }
    Cotacao Cotar(string cepDestino, int pesoGramas);
}
