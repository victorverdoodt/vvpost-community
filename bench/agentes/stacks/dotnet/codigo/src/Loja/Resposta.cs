using System.Text.Json.Nodes;

namespace Loja;

public record Resposta(int Status, JsonNode? Body);
