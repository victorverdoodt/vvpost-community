namespace Loja.Frete;

/// <summary>Cota com a TransNorte e, se ela falhar, com a EntregaJá.</summary>
public class Frete(IReadOnlyList<IProvedor> provedores)
{
    public Frete() : this([new TransNorte(), new EntregaJa()]) { }

    public virtual Cotacao Cotar(string cepDestino, int pesoGramas)
    {
        var falhas = new List<string>();
        foreach (var p in provedores)
        {
            try
            {
                return p.Cotar(cepDestino, pesoGramas);
            }
            catch (Exception e)
            {
                falhas.Add($"{p.Nome}: {e.Message}");
            }
        }
        throw new InvalidOperationException($"Nenhuma transportadora cotou o frete ({string.Join("; ", falhas)})");
    }
}
