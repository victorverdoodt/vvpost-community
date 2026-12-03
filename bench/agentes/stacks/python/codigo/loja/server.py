import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from .app import App

app = App()


class Handler(BaseHTTPRequestHandler):
    def _responder(self, status, corpo):
        dados = json.dumps(corpo, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(dados)))
        self.end_headers()
        self.wfile.write(dados)

    def _tratar(self):
        tamanho = int(self.headers.get("content-length") or 0)
        texto = self.rfile.read(tamanho).decode("utf-8") if tamanho else ""
        try:
            corpo = json.loads(texto) if texto else None
        except json.JSONDecodeError:
            return self._responder(400, {"erro": {"codigo": "JSON_INVALIDO", "mensagem": "Corpo não é JSON"}})
        status, resposta = app.handle(self.command, self.path, corpo)
        self._responder(status, resposta)

    do_GET = do_POST = do_PUT = do_DELETE = do_PATCH = _tratar

    def log_message(self, *args):
        pass


def main():
    porta = int(os.environ.get("PORT", "3000"))
    servidor = ThreadingHTTPServer(("127.0.0.1", porta), Handler)
    print(f"loja-api em http://localhost:{porta}", flush=True)
    servidor.serve_forever()


if __name__ == "__main__":
    main()
