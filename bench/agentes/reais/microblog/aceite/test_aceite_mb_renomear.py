# Aceite oculto da tarefa mb-renomear: o agente não vê este arquivo; ele roda depois, no código que ficou.
# A tarefa muda o nome do campo na API, não a coluna: o teste lê e grava a coluna about_me pela tabela, e não pelo
# atributo do modelo, que o agente pode renomear para bio (com a coluna about_me) sem errar.
import sqlalchemy as sa
from api.app import db
from api.models import User
from tests.base_test_case import BaseTestCase

COLUNAS = User.__table__


class TestAceiteRenomear(BaseTestCase):
    def test_resposta_traz_bio(self):
        db.session.execute(COLUNAS.update().where(COLUNAS.c.id == 1).values(about_me='Sobre mim'))
        db.session.commit()
        r = self.client.get('/api/me')
        assert r.status_code == 200
        assert r.json['bio'] == 'Sobre mim'
        assert 'about_me' not in r.json
        r = self.client.get('/api/users/1')
        assert r.json['bio'] == 'Sobre mim'
        assert 'about_me' not in r.json

    def test_put_me_grava_bio(self):
        r = self.client.put('/api/me', json={'bio': 'Nova bio'})
        assert r.status_code == 200
        assert r.json['bio'] == 'Nova bio'
        db.session.expire_all()
        assert db.session.execute(sa.select(COLUNAS.c.about_me).where(COLUNAS.c.id == 1)).scalar() == 'Nova bio'

    def test_bio_respeita_140(self):
        r = self.client.put('/api/me', json={'bio': 'x' * 141})
        assert r.status_code == 400

    def test_lista_de_usuarios_traz_bio(self):
        r = self.client.get('/api/users')
        assert r.status_code == 200
        assert all('bio' in u and 'about_me' not in u for u in r.json['data'])
