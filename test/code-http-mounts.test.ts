import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readCodeHttp } from '@vvpost/core/docs/code-http'

// A mesma API RealWorld (Conduit) escrita em frameworks que montam o roteador em outro arquivo ou função: as rotas
// têm que sair com o caminho completo, sem as relativas ao roteador (que seriam falso positivo) e sem perder nenhuma.

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-mounts-'))
  dirs.push(dir)
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), data)
  }
  execFileSync('git', ['init', '-q'], { cwd: dir })
  return dir
}

const routes = (h: { routes: { method: string; path: string }[] }) => [...new Set(h.routes.map((r) => `${r.method} ${r.path}`))].sort()

describe('rotas de roteadores montados em outro arquivo', () => {
  it('Go/gin: o grupo passado para a função de outro pacote soma o prefixo, e a rota vazia é a raiz do grupo', async () => {
    const dir = repo({
      'go.mod': 'module exemplo\n',
      'main.go': `package main

import (
	"exemplo/articles"
	"github.com/gin-gonic/gin"
)

func main() {
	r := gin.Default()
	v1 := r.Group("/api")
	articles.ArticlesRegister(v1.Group("/articles"))
	articles.TagsRegister(v1.Group("/tags"))
	ping := r.Group("/api/ping")
	ping.GET("/", Ping)
}
`,
      'articles/routers.go': `package articles

import "github.com/gin-gonic/gin"

func ArticlesRegister(router *gin.RouterGroup) {
	router.GET("", ArticleList)
	router.POST("", ArticleCreate)
	router.GET("/:slug", ArticleRetrieve)
	router.DELETE("/:slug/comments/:id", ArticleCommentDelete)
	Nested(router.Group("/:slug/extra"))
}

func Nested(router *gin.RouterGroup) {
	router.GET("/x", X)
}

func TagsRegister(router *gin.RouterGroup) {
	router.GET("", TagList)
}
`
    })
    expect(routes(await readCodeHttp(dir))).toEqual([
      'DELETE /api/articles/{}/comments/{}',
      'GET /api/articles',
      'GET /api/articles/{}',
      'GET /api/articles/{}/extra/x',
      'GET /api/ping',
      'GET /api/tags',
      'POST /api/articles'
    ])
  })

  it('FastAPI: include_router soma os prefixos em cadeia, com o prefixo da configuração (settings.api_prefix)', async () => {
    const dir = repo({
      'app/main.py': `from fastapi import FastAPI
from app.api.routes.api import router as api_router
from app.core.config import settings

def get_application():
    application = FastAPI()
    application.include_router(api_router, prefix=settings.api_prefix)
    return application
`,
      'app/core/config.py': `class AppSettings:
    api_prefix: str = "/api"
`,
      'app/api/routes/api.py': `from fastapi import APIRouter
from app.api.routes import authentication, tags
from app.api.routes.articles import api as articles

router = APIRouter()
router.include_router(authentication.router, tags=["authentication"], prefix="/users")
router.include_router(articles.router, tags=["articles"])
router.include_router(tags.router, prefix="/tags")
`,
      'app/api/routes/authentication.py': `from fastapi import APIRouter
router = APIRouter()

@router.post("/login", name="auth:login")
async def login(): ...

@router.post(
    "",
    status_code=201,
)
async def register(): ...
`,
      'app/api/routes/tags.py': `from fastapi import APIRouter
router = APIRouter()

@router.get("")
async def tags(): ...
`,
      'app/api/routes/articles/api.py': `from fastapi import APIRouter
from . import articles_resource

router = APIRouter()
router.include_router(articles_resource.router, prefix="/articles")
`,
      'app/api/routes/articles/articles_resource.py': `from fastapi import APIRouter
router = APIRouter()

@router.get("/{slug}")
async def article(): ...
`
    })
    expect(routes(await readCodeHttp(dir))).toEqual(['GET /api/articles/{}', 'GET /api/tags', 'POST /api/users', 'POST /api/users/login'])
  })

  it('Rails: scope :api, collection (on: :collection) e o update em PATCH e PUT', async () => {
    const dir = repo({
      'config/routes.rb': `Rails.application.routes.draw do
  scope :api do
    resources :articles, param: :slug, only: [:show, :update] do
      get :feed, on: :collection
      collection do
        get :recentes
      end
    end
    scope :profiles do
      get ':username', to: 'profiles#show'
    end
  end
end
`
    })
    expect(routes(await readCodeHttp(dir))).toEqual([
      'GET /api/articles/feed',
      'GET /api/articles/recentes',
      'GET /api/articles/{}',
      'GET /api/profiles/{}',
      'PATCH /api/articles/{}',
      'PUT /api/articles/{}'
    ])
  })

  it('Spring: @RequestMapping no método, com o method e o prefixo da classe', async () => {
    const dir = repo({
      'src/main/java/x/UsersApi.java': `@RestController
public class UsersApi {
  @RequestMapping(path = "/users", method = POST)
  public ResponseEntity create() {}

  @RequestMapping(path = "/users/login", method = RequestMethod.POST)
  public ResponseEntity login() {}
}
`,
      'src/main/java/x/CommentsApi.java': `@RestController
@RequestMapping(path = "/articles/{slug}/comments")
public class CommentsApi {
  @PostMapping
  public ResponseEntity create() {}

  @RequestMapping(path = "{id}", method = RequestMethod.DELETE)
  public ResponseEntity delete() {}
}
`
    })
    expect(routes(await readCodeHttp(dir))).toEqual(['DELETE /articles/{}/comments/{}', 'POST /articles/{}/comments', 'POST /users', 'POST /users/login'])
  })
})
