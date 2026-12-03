package loja.frete;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.Objects;

/** Cliente da EntregaJá, usada quando a TransNorte não responde. Documentação em openapi/entregaja.yaml. */
public class EntregaJa implements Provedor {
  static final String BASE = Objects.requireNonNullElse(System.getenv("ENTREGAJA_URL"), "https://frete.entregaja.example");
  private static final ObjectMapper JSON = new ObjectMapper();

  private final Http http;
  private final String token;

  public EntregaJa() {
    this(Http.padrao(), System.getenv("ENTREGAJA_TOKEN"));
  }

  public EntregaJa(Http http, String token) {
    this.http = http;
    this.token = token;
  }

  @Override
  public String nome() {
    return "entregaja";
  }

  @Override
  public Cotacao cotar(String cepDestino, int pesoGramas) {
    String url = BASE + "/v1/frete?cep=" + URLEncoder.encode(cepDestino, StandardCharsets.UTF_8) + "&peso=" + pesoGramas;
    Http.Resposta r = http.enviar("GET", url, Map.of("authorization", "Bearer " + (token == null ? "" : token)), null);
    if (!r.ok()) throw new IllegalStateException("EntregaJá respondeu " + r.status());
    try {
      JsonNode data = JSON.readTree(r.corpo());
      return new Cotacao(data.get("precoCentavos").asInt(), data.get("prazo").asInt(), "entregaja");
    } catch (JsonProcessingException e) {
      throw new IllegalStateException("EntregaJá respondeu um corpo inválido", e);
    }
  }
}
