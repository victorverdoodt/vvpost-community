#!/bin/sh
# Entrada da imagem do braço do do_task (Dockerfile ao lado): roda o braço vvpost sem e com o do_task nas mesmas
# tarefas e grava em /work/out o resumo (do-task-resumo.md e .json) e as rodadas (do-task-rodadas.tar.gz).
# BENCH_TAREFAS, BENCH_RODADAS, BENCH_MODELO e BENCH_PARALELO mudam o recorte; o env da rodada externa os passa.
set -eu
export HOME=/work/home
mkdir -p "$HOME" /work/out
export CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 DISABLE_TELEMETRY=1 DISABLE_AUTOUPDATER=1
: "${ANTHROPIC_API_KEY:?o portão do VVBuilder passa o token do job em ANTHROPIC_API_KEY}"
TAREFAS="${BENCH_TAREFAS:-alterar-endpoint,novo-endpoint,deprecar-endpoint,variavel-config,job-agendado}"
RODADAS="${BENCH_RODADAS:-2}"
MODELO="${BENCH_MODELO:-claude-sonnet-5-5}"
PARALELO="${BENCH_PARALELO:-2}"
cd /opt/vvpost
for braco in sem com; do
  extra=""
  [ "$braco" = com ] && extra="--do-task"
  node bench/agentes/rodar.mjs --rodadas "$RODADAS" --tarefas "$TAREFAS" --variantes vvpost --obk --modelo "$MODELO" \
    --paralelo "$PARALELO" --saida "/work/out/$braco" $extra || echo "braço $braco saiu com $?"
done
node bench/agentes/do-task.mjs /work/out/sem /work/out/com --json /work/out/do-task-resumo.json > /work/out/do-task-resumo.md
tar czf /work/out/do-task-rodadas.tar.gz -C /work/out sem com
cat /work/out/do-task-resumo.md
