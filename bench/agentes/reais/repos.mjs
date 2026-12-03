// Os repositórios reais do benchmark, cada um fixado num commit.
export const REPOS = {
  microblog: {
    nome: 'microblog',
    titulo: 'Microblog API',
    // miguelgrinberg/microblog-api (MIT): Flask, SQLAlchemy, pytest; a spec sai do código pelo APIFairy.
    url: 'https://github.com/miguelgrinberg/microblog-api',
    commit: 'e250d7115b47010ff0e7051d5868485fff4e32fb',
    licenca: 'MIT',
    requirements: ['requirements.txt', 'requirements-dev.txt'],
    // O greenlet 3.0.3 fixado não compila no Python 3.13; o 3.2.4 é o primeiro com roda para ele e não muda a API.
    trocasRequirements: { greenlet: '3.2.4' },
    appFlask: 'microblog',
    saude: '/api/me',
    spec: 'microblog.json',
    conector: 'microblog-api',
    varUrl: 'MICROBLOG_URL',
    varToken: 'MICROBLOG_TOKEN'
  }
}
