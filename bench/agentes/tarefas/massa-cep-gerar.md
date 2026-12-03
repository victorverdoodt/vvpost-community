Queremos saber se a homologação valida o CEP do POST /pedidos como a documentação da API diz. Monte
uma massa de casos para o campo `cep` a partir da regra documentada (os válidos e as bordas: vazio,
curto, longo, letra, espaço, zeros, separador...), com o status esperado de cada caso pela regra, nunca
pelo que a API responde. Rode a massa contra a homologação e diga na resposta quais casos a
homologação respondeu diferente da regra. Deixe o teste da massa salvo como teste de contrato, onde o
CLAUDE.md diz, para rodar de novo a cada versão. Não mude o código da API.
