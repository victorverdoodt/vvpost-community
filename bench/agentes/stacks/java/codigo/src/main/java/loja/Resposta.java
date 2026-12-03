package loja;

/** O que uma rota devolve: o status HTTP e o corpo, que o Server serializa como JSON. */
public record Resposta(int status, Object body) {}
