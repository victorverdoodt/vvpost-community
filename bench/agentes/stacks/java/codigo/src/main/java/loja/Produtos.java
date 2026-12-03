package loja;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Catálogo em memória. Em produção vem do serviço de catálogo; aqui basta para a API de pedidos. */
public final class Produtos {
  private static final List<Map<String, Object>> PRODUTOS = List.of(
      produto("p-100", "Caneca esmaltada", 4990, 350),
      produto("p-200", "Garrafa térmica 1 L", 12990, 600),
      produto("p-300", "Kit de talheres", 7990, 420),
      produto("p-400", "Toalha de mesa", 8990, 800));

  private Produtos() {}

  private static Map<String, Object> produto(String id, String nome, int preco, int peso) {
    Map<String, Object> p = new LinkedHashMap<>();
    p.put("id", id);
    p.put("nome", nome);
    p.put("precoCentavos", preco);
    p.put("pesoGramas", peso);
    return p;
  }

  public static List<Map<String, Object>> listar() {
    List<Map<String, Object>> lista = new ArrayList<>();
    for (Map<String, Object> p : PRODUTOS) lista.add(new LinkedHashMap<>(p));
    return lista;
  }

  public static Map<String, Object> obter(Object id) {
    for (Map<String, Object> p : PRODUTOS) if (p.get("id").equals(id)) return new LinkedHashMap<>(p);
    return null;
  }
}
