import { describe, expect, it } from 'vitest'
import { routeAccessInText } from '@vvpost/extractors/access'
import { abpRoutes } from '@vvpost/extractors/http-frameworks'
import { httpInText } from '@vvpost/extractors/http'

const BOOKS = `using Volo.Abp.Application.Services;

namespace Acme.BookStore.Books;

[Authorize(BookStorePermissions.Books.Default)]
public class BookAppService : ApplicationService, IBookAppService
{
    private readonly IRepository<Book, Guid> _repository;

    public BookAppService(IRepository<Book, Guid> repository) { _repository = repository; }

    public async Task<BookDto> GetAsync(Guid id) { return null; }

    public virtual async Task<PagedResultDto<BookDto>> GetListAsync(PagedAndSortedResultRequestDto input)
    {
        if (input == null) { return null; }
        return null;
    }

    [Authorize(BookStorePermissions.Books.Create)]
    public async Task<BookDto> CreateAsync(CreateBookDto input) { return null; }

    public async Task UpdateAsync(Guid id, UpdateBookDto input) { }

    public async Task DeleteAsync(Guid id) { }

    public async Task<AuthorDto> GetAuthorAsync(Guid id) { return null; }

    public async Task PublishAsync(Guid id) { }

    [AllowAnonymous]
    public Task<List<BookDto>> GetFeaturedBooksAsync() { return null; }

    private void Helper() { }

    public static BookDto Map(Book b) => null;
}
`

const CRUD = `[Authorize(StorePermissions.Authors.Default)]
public class AuthorAppService : CrudAppService<Author, AuthorDto, Guid, PagedAndSortedResultRequestDto, CreateAuthorDto>, IAuthorAppService
{
    public AuthorAppService(IRepository<Author, Guid> repository) : base(repository) { }

    public Task<List<AuthorDto>> GetByCountryAsync(string country) { return null; }
}

[RemoteService(false)]
public class InternalAppService : ApplicationService
{
    public Task GetAsync() { return null; }
}

[Route("api/orders")]
public class OrderAppService : ApplicationService
{
    [HttpGet("{id}")]
    public Task GetAsync(Guid id) { return null; }
}
`

describe('rotas do ABP por convenção (application service sem [Route])', () => {
  it('cada método público vira a rota de /api/app/<serviço>, com o verbo pelo nome e o {id}', () => {
    expect(abpRoutes(BOOKS).map((r) => `${r.method} ${r.path}`)).toEqual([
      'GET /api/app/book/{id}',
      'GET /api/app/book',
      'POST /api/app/book',
      'PUT /api/app/book/{id}',
      'DELETE /api/app/book/{id}',
      'GET /api/app/book/{id}/author',
      'POST /api/app/book/{id}/publish',
      'GET /api/app/book/featured-books'
    ])
    expect(abpRoutes(BOOKS)[0]!.line).toBe(12)
  })

  it('o CrudAppService traz os cinco herdados; [RemoteService(false)] e a classe com [Route] ficam de fora', () => {
    expect(abpRoutes(CRUD).map((r) => `${r.method} ${r.path}`)).toEqual([
      'GET /api/app/author/{id}',
      'GET /api/app/author',
      'POST /api/app/author',
      'PUT /api/app/author/{id}',
      'DELETE /api/app/author/{id}',
      'GET /api/app/author/by-country'
    ])
    // A rota do OrderAppService continua vindo do [HttpGet] do MVC.
    const routes = httpInText('src/Orders.cs', CRUD).routes.map((r) => `${r.method} ${r.path}`)
    expect(routes).not.toContain('GET /api/app/internal')
    expect(routes).toContain('GET /api/app/author/by-country')
  })

  it('o que cada rota exige: o [Authorize] do método, o da classe e o [AllowAnonymous]', () => {
    // O caminho normalizado troca o nome do parâmetro por {}.
    const access = Object.fromEntries(routeAccessInText('src/Books/BookAppService.cs', BOOKS).map((r) => [`${r.method} ${r.full}`, r]))
    const names = (key: string) => access[key]!.requires.flatMap((q) => q.names)
    expect(names('GET /api/app/book/{}')).toEqual(['BookStorePermissions.Books.Default'])
    expect(names('POST /api/app/book')).toEqual(expect.arrayContaining(['BookStorePermissions.Books.Default', 'BookStorePermissions.Books.Create']))
    expect(access['GET /api/app/book/featured-books']!.anonymous).toBe(true)
    const crud = Object.fromEntries(routeAccessInText('src/AuthorAppService.cs', CRUD).map((r) => [`${r.method} ${r.full}`, r]))
    expect(crud['DELETE /api/app/author/{}']!.requires.flatMap((q) => q.names)).toEqual(['StorePermissions.Authors.Default'])
  })
})
