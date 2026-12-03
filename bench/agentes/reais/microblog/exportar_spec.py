# Grava a descrição OpenAPI que o APIFairy gera do código: python exportar_spec.py <arquivo>
import json
import sys

from api.app import create_app

spec = create_app().test_client().get('/apispec.json').json
with open(sys.argv[1], 'w') as f:
    json.dump(spec, f, indent=2, ensure_ascii=False)
    f.write('\n')
print(f'{sys.argv[1]}: {len(spec["paths"])} caminhos')
