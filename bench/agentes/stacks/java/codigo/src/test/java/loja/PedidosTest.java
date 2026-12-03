package loja;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.List;
import java.util.Map;
import loja.frete.Cotacao;
import loja.frete.Frete;
import org.junit.jupiter.api.Test;

class PedidosTest {
  private static App novoApp(Frete frete) {
    return new App(frete, () -> Apoio.AGORA);
  }

  private static App novoApp() {
    return novoApp(new Apoio.FreteFixo());
  }

  private static Map<String, Object> pedido(String produtoId, String cep) {
    return Map.of("itens", List.of(Map.of("produtoId", produtoId)), "cep", cep);
  }

  @SuppressWarnings("unchecked")
  private static Map<String, Object> corpo(Resposta r) {
    return (Map<String, Object>) r.body();
  }

  @SuppressWarnings("unchecked")
  private static String codigoDoErro(Resposta r) {
    return (String) ((Map<String, Object>) corpo(r).get("erro")).get("codigo");
  }

  @Test
  void postPedidosCriaOPedidoComFreteETotal() {
    Apoio.FreteFixo frete = new Apoio.FreteFixo(1990);
    Resposta r = novoApp(frete).handle("POST", "/pedidos", Map.of("itens", List.of(Map.of("produtoId", "p-100", "quantidade", 2)), "cep", "01310-100"));
    assertEquals(201, r.status());
    assertEquals(9980, corpo(r).get("subtotalCentavos"));
    assertEquals(1990, corpo(r).get("freteCentavos"));
    assertEquals(11970, corpo(r).get("totalCentavos"));
    assertEquals("01310100", corpo(r).get("cep"));
    assertEquals("aguardando_pagamento", corpo(r).get("status"));
    assertEquals(Map.of("cepDestino", "01310100", "pesoGramas", 700), frete.chamadas.get(0));
  }

  @Test
  void postPedidosRecusaCepInvalido() {
    Resposta r = novoApp().handle("POST", "/pedidos", pedido("p-100", "123"));
    assertEquals(400, r.status());
    assertEquals("CEP_INVALIDO", codigoDoErro(r));
  }

  @Test
  void postPedidosRecusaPedidoSemItens() {
    Resposta r = novoApp().handle("POST", "/pedidos", Map.of("itens", List.of(), "cep", "01310100"));
    assertEquals(400, r.status());
    assertEquals("ITENS_OBRIGATORIOS", codigoDoErro(r));
  }

  @Test
  void postPedidosRecusaProdutoInexistente() {
    assertEquals(422, novoApp().handle("POST", "/pedidos", pedido("p-999", "01310100")).status());
  }

  @Test
  @SuppressWarnings("unchecked")
  void getPedidosFiltraPorStatus() {
    App app = novoApp();
    Resposta a = app.handle("POST", "/pedidos", pedido("p-100", "01310100"));
    app.handle("POST", "/pedidos", pedido("p-200", "01310100"));
    app.handle("POST", "/pedidos/" + corpo(a).get("id") + "/cancelamento", Map.of("motivo", "desistiu"));
    List<Map<String, Object>> pedidos = (List<Map<String, Object>>) corpo(app.handle("GET", "/pedidos?status=cancelado", null)).get("pedidos");
    assertEquals(1, pedidos.size());
    assertEquals("desistiu", pedidos.get(0).get("motivoCancelamento"));
  }

  @Test
  void getPedidoDevolve404ParaPedidoQueNaoExiste() {
    Resposta r = novoApp().handle("GET", "/pedidos/ped-1", null);
    assertEquals(404, r.status());
    assertEquals("PEDIDO_NAO_ENCONTRADO", codigoDoErro(r));
  }

  @Test
  void postPedidosDevolve503QuandoNenhumaTransportadoraCota() {
    Frete fora = new Frete(List.of()) {
      @Override
      public Cotacao cotar(String cep, int peso) {
        throw new IllegalStateException("fora do ar");
      }
    };
    Resposta r = novoApp(fora).handle("POST", "/pedidos", pedido("p-100", "01310100"));
    assertEquals(503, r.status());
    assertEquals("FRETE_INDISPONIVEL", codigoDoErro(r));
  }
}
