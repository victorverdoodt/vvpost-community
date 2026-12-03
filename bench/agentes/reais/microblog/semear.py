# Semeia a homologação do Microblog com dados fixos e emite um token de acesso.
# Roda no checkout limpo do repositório, com DATABASE_URL apontando para o banco da rodada:
#   python semear.py   (imprime um JSON com o token e as respostas esperadas)
import json
import random
import sys
from datetime import datetime, timedelta

sys.path.insert(0, '.')
from api.app import create_app, db  # noqa: E402
from api.models import Post, Token, User  # noqa: E402

PALAVRAS = ['python', 'deploy', 'café', 'testes', 'react', 'docker', 'chuva', 'livro', 'sqlite', 'reunião',
            'viagem', 'música', 'api', 'bug', 'fim de semana', 'django', 'frasco']
FLASK = ['flask', 'Flask', 'FLASK', 'Flask-SQLAlchemy']
NOMES = ['marina', 'joao', 'carla', 'diego', 'helena', 'otavio', 'paula', 'rafael', 'sofia', 'tiago',
         'vera', 'bruno', 'lia', 'mauro']

app = create_app()
with app.app_context():
    db.create_all()
    rnd = random.Random(20241203)
    usuarios = {}
    for nome in NOMES + ['analista']:
        u = User(username=nome, email=f'{nome}@microblog.example', password=f'{nome}-{rnd.random()}',
                 about_me=f'Perfil de {nome}')
        db.session.add(u)
        usuarios[nome] = u
    db.session.flush()
    inicio = datetime(2024, 1, 1)
    esperado = {'abril': 0, 'abrilFlask': 0}
    for nome in NOMES:
        n = 90 if nome == 'marina' else rnd.randint(8, 30)
        for _ in range(n):
            ts = inicio + timedelta(seconds=rnd.randint(0, 181 * 86400))
            palavras = [rnd.choice(PALAVRAS) for _ in range(rnd.randint(3, 9))]
            if rnd.random() < 0.3:
                palavras.insert(rnd.randint(0, len(palavras)), rnd.choice(FLASK))
            texto = ' '.join(palavras)
            db.session.add(Post(text=f'Sobre {texto}.', timestamp=ts, user_id=usuarios[nome].id))
            if nome == 'marina' and ts.year == 2024 and ts.month == 4:
                esperado['abril'] += 1
                if 'flask' in texto.lower():
                    esperado['abrilFlask'] += 1
    t = Token(user=usuarios['analista'])
    t.generate()
    db.session.add(t)
    db.session.commit()
    print(json.dumps({'token': t.access_token_jwt, 'esperado': esperado}))
