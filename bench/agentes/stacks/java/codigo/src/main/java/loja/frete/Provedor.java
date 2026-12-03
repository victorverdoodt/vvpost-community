package loja.frete;

public interface Provedor {
  String nome();

  Cotacao cotar(String cepDestino, int pesoGramas);
}
