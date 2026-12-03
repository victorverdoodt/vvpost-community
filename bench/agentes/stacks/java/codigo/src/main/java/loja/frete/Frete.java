package loja.frete;

import java.util.ArrayList;
import java.util.List;

/** Cota com a TransNorte e, se ela falhar, com a EntregaJá. */
public class Frete {
  private final List<Provedor> provedores;

  public Frete() {
    this(List.of(new TransNorte(), new EntregaJa()));
  }

  public Frete(List<Provedor> provedores) {
    this.provedores = provedores;
  }

  public Cotacao cotar(String cepDestino, int pesoGramas) {
    List<String> falhas = new ArrayList<>();
    for (Provedor p : provedores) {
      try {
        return p.cotar(cepDestino, pesoGramas);
      } catch (RuntimeException e) {
        falhas.add(p.nome() + ": " + e.getMessage());
      }
    }
    throw new IllegalStateException("Nenhuma transportadora cotou o frete (" + String.join("; ", falhas) + ")");
  }
}
