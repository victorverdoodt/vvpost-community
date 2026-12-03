package loja;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import loja.frete.Cotacao;
import loja.frete.EntregaJa;
import loja.frete.Frete;
import loja.frete.Provedor;
import loja.frete.TransNorte;
import org.junit.jupiter.api.Test;

class FreteTest {
  private static Provedor falha(String nome) {
    return new Provedor() {
      public String nome() {
        return nome;
      }

      public Cotacao cotar(String cep, int peso) {
        throw new IllegalStateException("fora");
      }
    };
  }

  @Test
  void transNorteCotaEmReaisEConverteParaCentavos() {
    Apoio.HttpFalso http = new Apoio.HttpFalso("{\"valor\": 23.5, \"prazoDiasUteis\": 3}");
    Cotacao r = new TransNorte(http, "k").cotar("01310100", 1500);
    assertEquals(new Cotacao(2350, 3, "transnorte"), r);
    assertTrue(http.chamadas.get(0).url().endsWith("/cotacoes"));
    assertTrue(http.chamadas.get(0).corpo().contains("\"pesoKg\":1.5"));
    assertEquals("k", http.chamadas.get(0).headers().get("x-api-key"));
  }

  @Test
  void entregaJaCotaPorQueryString() {
    Apoio.HttpFalso http = new Apoio.HttpFalso("{\"precoCentavos\": 1800, \"prazo\": 5}");
    Cotacao r = new EntregaJa(http, "t").cotar("01310100", 700);
    assertEquals(new Cotacao(1800, 5, "entregaja"), r);
    assertTrue(http.chamadas.get(0).url().endsWith("/v1/frete?cep=01310100&peso=700"));
  }

  @Test
  void freteUsaAEntregaJaQuandoATransNorteFalha() {
    Provedor ok = new Provedor() {
      public String nome() {
        return "entregaja";
      }

      public Cotacao cotar(String cep, int peso) {
        return new Cotacao(1000, 6, "entregaja");
      }
    };
    assertEquals("entregaja", new Frete(List.of(falha("transnorte"), ok)).cotar("01310100", 100).transportadora());
  }

  @Test
  void freteFalhaComAListaDeErrosQuandoTodasFalham() {
    IllegalStateException e = assertThrows(IllegalStateException.class, () -> new Frete(List.of(falha("a"), falha("b"))).cotar("01310100", 100));
    assertTrue(e.getMessage().contains("a: fora; b: fora"));
  }
}
