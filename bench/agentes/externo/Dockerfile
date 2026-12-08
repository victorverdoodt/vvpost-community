# O braço do do_task do benchmark de agentes como rodada externa do VVBuilder (orchestrator/app/externo.py no vvbuilder):
# o worker sobe esta imagem com o token do job no lugar da chave e ANTHROPIC_BASE_URL no portão, que mede e cobra
# cada resposta do modelo (as do Claude Code e as do laço do do_task). A chave da Anthropic nunca entra aqui.
#
#   docker build -f bench/agentes/externo/Dockerfile -t vvpost-bench-dotask:<commit> .
FROM node:22-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g @anthropic-ai/claude-code --no-audit --no-fund && npm cache clean --force

WORKDIR /opt/vvpost
COPY . .
# O MCP e o CLI rodam no Node: o binário do Electron não é preciso para o build nem para o benchmark.
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
RUN npm ci --no-audit --no-fund && npm run build && npm cache clean --force

COPY bench/agentes/externo/rodar.sh /usr/local/bin/bench-dotask
ENTRYPOINT ["/usr/local/bin/bench-dotask"]
