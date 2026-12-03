package loja;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import loja.frete.Cotacao;
import loja.frete.Frete;
import loja.frete.Http;

final class Apoio {
  private Apoio() {}

  static final Instant AGORA = Instant.parse("2026-03-01T12:00:00Z");

  /** Frete falso para os testes: cota sempre o mesmo valor, sem rede. */
  static class FreteFixo extends Frete {
    final List<Map<String, Object>> chamadas = new ArrayList<>();
    private final Cotacao cotacao;

    FreteFixo(int valorCentavos) {
      super(List.of());
      this.cotacao = new Cotacao(valorCentavos, 4, "transnorte");
    }

    FreteFixo() {
      this(2500);
    }

    @Override
    public Cotacao cotar(String cepDestino, int pesoGramas) {
      chamadas.add(Map.of("cepDestino", cepDestino, "pesoGramas", pesoGramas));
      return cotacao;
    }
  }

  record Chamada(String metodo, String url, Map<String, String> headers, String corpo) {}

  static class HttpFalso implements Http {
    final List<Chamada> chamadas = new ArrayList<>();
    private final Resposta resposta;

    HttpFalso(String corpo) {
      this(200, corpo);
    }

    HttpFalso(int status, String corpo) {
      this.resposta = new Resposta(status, corpo);
    }

    @Override
    public Resposta enviar(String metodo, String url, Map<String, String> headers, String corpo) {
      chamadas.add(new Chamada(metodo, url, headers, corpo));
      return resposta;
    }
  }
}
