package loja;

import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import loja.frete.Frete;

/**
 * Rotas da API. handle() recebe método, caminho e corpo já lido, e devolve a Resposta: o Server só
 * traduz isso para HTTP, e os testes chamam handle() direto.
 */
public class App {
  private interface Rota {
    Resposta tratar(Matcher m, Map<String, Object> corpo, Map<String, String> query);
  }

  private record Entrada(String metodo, Pattern padrao, Rota rota) {}

  private final List<Entrada> rotas;

  public App() {
    this(new Frete(), Instant::now);
  }

  public App(Frete frete, Supplier<Instant> agora) {
    Pedidos pedidos = new Pedidos(frete, agora);
    rotas = List.of(
        new Entrada("GET", Pattern.compile("^/produtos$"), (m, b, q) -> new Resposta(200, Map.of("produtos", Produtos.listar()))),
        new Entrada("GET", Pattern.compile("^/pedidos$"), (m, b, q) -> new Resposta(200, Map.of("pedidos", pedidos.listar(q.get("status"))))),
        new Entrada("POST", Pattern.compile("^/pedidos$"), (m, b, q) -> new Resposta(201, pedidos.criar(b))),
        new Entrada("GET", Pattern.compile("^/pedidos/([\\w-]+)$"), (m, b, q) -> new Resposta(200, pedidos.obter(m.group(1)))),
        new Entrada("POST", Pattern.compile("^/pedidos/([\\w-]+)/cancelamento$"),
            (m, b, q) -> new Resposta(200, pedidos.cancelar(m.group(1), b == null ? null : b.get("motivo")))));
  }

  public Resposta handle(String metodo, String url, Map<String, Object> corpo) {
    URI uri = URI.create(url);
    String caminho = uri.getPath();
    Map<String, String> query = new HashMap<>();
    if (uri.getRawQuery() != null) {
      for (String par : uri.getRawQuery().split("&")) {
        String[] kv = par.split("=", 2);
        query.put(URLDecoder.decode(kv[0], StandardCharsets.UTF_8), kv.length > 1 ? URLDecoder.decode(kv[1], StandardCharsets.UTF_8) : "");
      }
    }
    for (Entrada e : rotas) {
      Matcher m = e.padrao().matcher(caminho);
      if (m.matches() && e.metodo().equals(metodo)) {
        try {
          return e.rota().tratar(m, corpo, query);
        } catch (ErroApi erro) {
          return new Resposta(erro.status, erro.corpo());
        }
      }
    }
    ErroApi naoExiste = new ErroApi(404, "ROTA_INEXISTENTE", metodo + " " + caminho + " não existe");
    return new Resposta(404, naoExiste.corpo());
  }
}
