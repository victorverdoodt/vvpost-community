import json
import urllib.error
import urllib.request


class Resposta:
    def __init__(self, status, corpo):
        self.status = status
        self.ok = 200 <= status < 300
        self._corpo = corpo

    def json(self):
        return json.loads(self._corpo) if self._corpo else None


def requisitar(url, method="GET", headers=None, body=None, timeout=10):
    """O fetch dos clientes das transportadoras: devolve status e corpo, sem lançar em 4xx/5xx."""
    dados = body.encode("utf-8") if isinstance(body, str) else body
    req = urllib.request.Request(url, data=dados, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return Resposta(r.status, r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return Resposta(e.code, e.read().decode("utf-8"))
