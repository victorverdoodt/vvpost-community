package loja;

import java.util.LinkedHashMap;
import java.util.Map;

public class ErroApi extends RuntimeException {
  public final int status;
  public final String codigo;

  public ErroApi(int status, String codigo, String mensagem) {
    super(mensagem);
    this.status = status;
    this.codigo = codigo;
  }

  public Map<String, Object> corpo() {
    Map<String, Object> erro = new LinkedHashMap<>();
    erro.put("codigo", codigo);
    erro.put("mensagem", getMessage());
    return Map.of("erro", erro);
  }
}
