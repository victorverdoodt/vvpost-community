# Escala: 90 rodadas

Modelo `claude-sonnet-5-5`. Custo médio, passos e corretas por tarefa, N e variante. Gerado por `escala.mjs --resumir`.

| Tarefa | Variante | N = 4 | N = 8 | N = 16 |
| --- | --- | --- | --- | --- |
| escala-auth | Sem o VVPost | US$ 0,123 · 21,0 passos · 3/3 · 0 falsas | US$ 0,124 · 17,0 passos · 3/3 · 0 falsas | US$ 0,167 · 22,0 passos · 3/3 · 0 falsas |
| escala-auth | VVPost | US$ 0,150 · 15,0 passos · 3/3 · 0 falsas | US$ 0,189 · 15,7 passos · 3/3 · 0 falsas | US$ 0,288 · 15,3 passos · 3/3 · 0 falsas |
| escala-erro | Sem o VVPost | US$ 0,041 · 3,0 passos · 3/3 · 0 falsas | US$ 0,038 · 2,0 passos · 3/3 · 0 falsas | US$ 0,048 · 2,3 passos · 3/3 · 0 falsas |
| escala-erro | VVPost | US$ 0,063 · 4,3 passos · 3/3 · 0 falsas | US$ 0,062 · 4,3 passos · 3/3 · 0 falsas | US$ 0,064 · 4,7 passos · 3/3 · 0 falsas |
| escala-campo | Sem o VVPost | US$ 0,061 · 8,3 passos · 3/3 · 0 falsas | US$ 0,069 · 9,3 passos · 3/3 · 0 falsas | US$ 0,082 · 9,7 passos · 3/3 · 0 falsas |
| escala-campo | VVPost | US$ 0,089 · 8,7 passos · 3/3 · 0 falsas | US$ 0,093 · 10,0 passos · 3/3 · 0 falsas | US$ 0,089 · 8,3 passos · 3/3 · 0 falsas |
| escala-enderecos | Sem o VVPost | US$ 0,031 · 2,3 passos · 3/3 | US$ 0,034 · 3,0 passos · 3/3 | US$ 0,040 · 3,3 passos · 3/3 |
| escala-enderecos | VVPost | US$ 0,045 · 2,7 passos · 3/3 | US$ 0,045 · 2,0 passos · 3/3 | US$ 0,065 · 5,3 passos · 3/3 |
| escala-erros-exames | Sem o VVPost | US$ 0,050 · 6,0 passos · 3/3 | US$ 0,047 · 6,3 passos · 3/3 | US$ 0,048 · 5,0 passos · 3/3 |
| escala-erros-exames | VVPost | US$ 0,062 · 7,0 passos · 3/3 | US$ 0,061 · 7,7 passos · 3/3 | US$ 0,064 · 7,3 passos · 3/3 |
