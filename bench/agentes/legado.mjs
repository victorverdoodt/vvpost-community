// As bancadas montam e corrigem os projetos do VVPost em JSON (as fixtures de sempre). Desde a etapa 4 do .obk o
// VVPost só abre o projeto em .obk, e o modo legado (VVPOST_LEGACY_JSON=1) volta a abrir e criar JSON: vale para o
// CLI que a bancada chama na montagem e na correção. O agente medido não herda o modo (o ENV_PASSA do rodar.mjs não
// o passa): o braço vvpost roda sobre o projeto convertido para .obk, como quem usa o VVPost.
process.env['VVPOST_LEGACY_JSON'] ??= '1'
