# Aceite oculto da tarefa mb-filtro: o agente não vê este arquivo; ele roda depois, no código que ficou.
from api.app import db
from api.models import Post, User
from tests.base_test_case import BaseTestCase


class TestAceiteFiltro(BaseTestCase):
    def semear(self):
        outra = User(username='outra', email='outra@example.com', password='foo')
        db.session.add(outra)
        db.session.flush()
        textos = [(1, 'Aprendendo Flask hoje'), (1, 'sem nada'), (1, 'flask de novo'), (outra.id, 'FLASK no trabalho'),
                  (outra.id, 'outra coisa'), (1, 'Frasco não conta')]
        for uid, t in textos:
            db.session.add(Post(text=t, user_id=uid))
        db.session.commit()
        return outra.id

    def test_q_filtra_todos_os_posts(self):
        self.semear()
        r = self.client.get('/api/posts?q=fLaSk')
        assert r.status_code == 200
        textos = sorted(p['text'] for p in r.json['data'])
        assert textos == sorted(['Aprendendo Flask hoje', 'flask de novo', 'FLASK no trabalho'])
        assert r.json['pagination']['total'] == 3

    def test_q_filtra_os_posts_do_usuario(self):
        outra = self.semear()
        r = self.client.get(f'/api/users/{outra}/posts?q=flask')
        assert r.status_code == 200
        assert [p['text'] for p in r.json['data']] == ['FLASK no trabalho']
        assert r.json['pagination']['total'] == 1

    def test_q_com_paginacao(self):
        self.semear()
        r = self.client.get('/api/posts?q=flask&limit=2')
        assert r.status_code == 200
        assert len(r.json['data']) == 2
        assert r.json['pagination']['total'] == 3

    def test_sem_q_nada_muda(self):
        self.semear()
        r = self.client.get('/api/posts')
        assert r.status_code == 200
        assert r.json['pagination']['total'] == 6

    def test_q_sem_resultado(self):
        self.semear()
        r = self.client.get('/api/posts?q=inexistente')
        assert r.status_code == 200
        assert r.json['data'] == []
        assert r.json['pagination']['total'] == 0
