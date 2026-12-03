package loja.frete;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;

/** O fetch dos clientes das transportadoras: devolve status e corpo, sem lançar em 4xx/5xx. */
public interface Http {
  record Resposta(int status, String corpo) {
    public boolean ok() {
      return status >= 200 && status < 300;
    }
  }

  Resposta enviar(String metodo, String url, Map<String, String> headers, String corpo);

  static Http padrao() {
    HttpClient cliente = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
    return (metodo, url, headers, corpo) -> {
      HttpRequest.Builder req = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(10));
      headers.forEach(req::header);
      req.method(metodo, corpo == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(corpo));
      try {
        HttpResponse<String> r = cliente.send(req.build(), HttpResponse.BodyHandlers.ofString());
        return new Resposta(r.statusCode(), r.body());
      } catch (IOException e) {
        throw new IllegalStateException(e.getMessage(), e);
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
        throw new IllegalStateException(e);
      }
    };
  }
}
