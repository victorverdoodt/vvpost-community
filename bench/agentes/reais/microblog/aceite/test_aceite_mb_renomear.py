# Aceite oculto da tarefa mb-renomear: o agente não vê este arquivo; ele roda depois, no código que ficou.
from api.app import db
from api.models import User
from tests.base_test_case import BaseTestCase


class TestAceiteRenomear(BaseTestCase):
    def test_resposta_traz_bio(self):
        u = db.session.get(User, 1)
        u.about_me = 'Sobre mim'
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
        assert db.session.get(User, 1).about_me == 'Nova bio'

    def test_bio_respeita_140(self):
        r = self.client.put('/api/me', json={'bio': 'x' * 141})
        assert r.status_code == 400

    def test_lista_de_usuarios_traz_bio(self):
        r = self.client.get('/api/users')
        assert r.status_code == 200
        assert all('bio' in u and 'about_me' not in u for u in r.json['data'])
