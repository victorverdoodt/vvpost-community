package loja;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.Executors;

public final class Server {
  private static final ObjectMapper JSON = new ObjectMapper();

  private Server() {}

  @SuppressWarnings("unchecked")
  public static void main(String[] args) throws IOException {
    App app = new App();
    int porta = Integer.parseInt(System.getenv().getOrDefault("PORT", "3000"));
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", porta), 0);
    server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
    server.createContext("/", troca -> {
      String texto = new String(troca.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
      Resposta r;
      try {
        Map<String, Object> corpo = texto.isBlank() ? null : JSON.readValue(texto, Map.class);
        r = app.handle(troca.getRequestMethod(), troca.getRequestURI().toString(), corpo);
      } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
        r = new Resposta(400, Map.of("erro", Map.of("codigo", "JSON_INVALIDO", "mensagem", "Corpo não é JSON")));
      }
      byte[] dados = JSON.writeValueAsBytes(r.body());
      troca.getResponseHeaders().set("content-type", "application/json");
      troca.sendResponseHeaders(r.status(), dados.length);
      try (OutputStream out = troca.getResponseBody()) {
        out.write(dados);
      }
    });
    server.start();
    System.out.println("loja-api em http://localhost:" + porta);
  }
}
