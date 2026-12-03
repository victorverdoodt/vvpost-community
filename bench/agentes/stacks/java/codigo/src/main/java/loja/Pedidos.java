package loja;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;
import java.util.regex.Pattern;
import loja.frete.Cotacao;
import loja.frete.Frete;

public class Pedidos {
  private static final Pattern CEP = Pattern.compile("^\\d{5}-?\\d{3}$");

  private final Frete frete;
  private final Supplier<Instant> agora;
  private final Map<String, Map<String, Object>> pedidos = new LinkedHashMap<>();
  private int seq = 1000;

  public Pedidos(Frete frete, Supplier<Instant> agora) {
    this.frete = frete;
    this.agora = agora;
  }

  @SuppressWarnings("unchecked")
  public synchronized Map<String, Object> criar(Map<String, Object> entrada) {
    Object itensEntrada = entrada == null ? null : entrada.get("itens");
    if (!(itensEntrada instanceof List<?> lista) || lista.isEmpty()) {
      throw new ErroApi(400, "ITENS_OBRIGATORIOS", "Informe ao menos um item");
    }
    if (!(entrada.get("cep") instanceof String cep) || !CEP.matcher(cep).matches()) {
      throw new ErroApi(400, "CEP_INVALIDO", "CEP deve ter 8 dígitos");
    }
    int subtotal = 0;
    int peso = 0;
    List<Map<String, Object>> itens = new ArrayList<>();
    for (Object o : lista) {
      Map<String, Object> i = o instanceof Map<?, ?> m ? (Map<String, Object>) m : Map.of();
      Map<String, Object> produto = Produtos.obter(i.get("produtoId"));
      if (produto == null) throw new ErroApi(422, "PRODUTO_INEXISTENTE", "Produto " + i.get("produtoId") + " não existe");
      int quantidade = i.get("quantidade") instanceof Integer q && q > 0 ? q : 1;
      int preco = (Integer) produto.get("precoCentavos");
      subtotal += preco * quantidade;
      peso += (Integer) produto.get("pesoGramas") * quantidade;
      Map<String, Object> item = new LinkedHashMap<>();
      item.put("produtoId", produto.get("id"));
      item.put("quantidade", quantidade);
      item.put("precoCentavos", preco);
      itens.add(item);
    }
    String cepDestino = cep.replace("-", "");
    Cotacao cotacao;
    try {
      cotacao = frete.cotar(cepDestino, peso);
    } catch (RuntimeException e) {
      throw new ErroApi(503, "FRETE_INDISPONIVEL", e.getMessage());
    }
    String id = "ped-" + (++seq);
    Map<String, Object> pedido = new LinkedHashMap<>();
    pedido.put("id", id);
    pedido.put("status", "aguardando_pagamento");
    pedido.put("itens", itens);
    pedido.put("cep", cepDestino);
    pedido.put("subtotalCentavos", subtotal);
    pedido.put("freteCentavos", cotacao.valorCentavos());
    pedido.put("totalCentavos", subtotal + cotacao.valorCentavos());
    pedido.put("transportadora", cotacao.transportadora());
    pedido.put("criadoEm", agora.get().truncatedTo(ChronoUnit.MILLIS).toString());
    pedidos.put(id, pedido);
    return pedido;
  }

  public synchronized List<Map<String, Object>> listar(String status) {
    List<Map<String, Object>> lista = new ArrayList<>();
    for (Map<String, Object> p : pedidos.values()) if (status == null || status.equals(p.get("status"))) lista.add(p);
    return lista;
  }

  public synchronized Map<String, Object> obter(String id) {
    Map<String, Object> p = pedidos.get(id);
    if (p == null) throw new ErroApi(404, "PEDIDO_NAO_ENCONTRADO", "Pedido " + id + " não existe");
    return p;
  }

  public synchronized Map<String, Object> cancelar(String id, Object motivo) {
    Map<String, Object> p = obter(id);
    if ("enviado".equals(p.get("status"))) throw new ErroApi(409, "PEDIDO_JA_ENVIADO", "Pedido já enviado não pode ser cancelado");
    p.put("status", "cancelado");
    p.put("motivoCancelamento", motivo);
    return p;
  }
}
