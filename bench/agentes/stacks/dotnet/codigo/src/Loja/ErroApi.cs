using System.Text.Json.Nodes;

namespace Loja;

public class ErroApi(int status, string codigo, string mensagem) : Exception(mensagem)
{
    public int Status { get; } = status;
    public string Codigo { get; } = codigo;

    public JsonObject Corpo() => new() { ["erro"] = new JsonObject { ["codigo"] = Codigo, ["mensagem"] = Message } };
}
