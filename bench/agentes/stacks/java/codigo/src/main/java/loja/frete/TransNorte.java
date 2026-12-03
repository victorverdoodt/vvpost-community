package loja.frete;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Map;
import java.util.Objects;

/** Cliente da TransNorte (cotação de frete). Documentação da API em openapi/transnorte.yaml. */
public class TransNorte implements Provedor {
  static final String BASE = Objects.requireNonNullElse(System.getenv("TRANSNORTE_URL"), "https://api.transnorte.example/v2");
  private static final ObjectMapper JSON = new ObjectMapper();

  private final Http http;
  private final String apiKey;

  public TransNorte() {
    this(Http.padrao(), System.getenv("TRANSNORTE_API_KEY"));
  }

  public TransNorte(Http http, String apiKey) {
    this.http = http;
    this.apiKey = apiKey;
  }

  @Override
  public String nome() {
    return "transnorte";
  }

  @Override
  public Cotacao cotar(String cepDestino, int pesoGramas) {
    try {
      String corpo = JSON.writeValueAsString(Map.of("cepDestino", cepDestino, "pesoKg", pesoGramas / 1000.0));
      Http.Resposta r = http.enviar("POST", BASE + "/cotacoes", Map.of("content-type", "application/json", "x-api-key", apiKey == null ? "" : apiKey), corpo);
      if (!r.ok()) throw new IllegalStateException("TransNorte respondeu " + r.status());
      JsonNode data = JSON.readTree(r.corpo());
      return new Cotacao((int) Math.round(data.get("valor").asDouble() * 100), data.get("prazoDiasUteis").asInt(), "transnorte");
    } catch (JsonProcessingException e) {
      throw new IllegalStateException("TransNorte respondeu um corpo inválido", e);
    }
  }
}
