import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { composeDocumentation } from '@vvpost/core/docs'
import { withInfra } from '@vvpost/core/docs/c4-levels'
import { infraRole } from '@vvpost/core/docs/facts/infra'
import { infraResources } from '@vvpost/extractors/infra'
import { loadFlows } from '@vvpost/core/flows/workspace'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-infra-'))
  dirs.push(dir)
  for (const [path, text] of Object.entries({ '.git/HEAD': 'ref: refs/heads/main\n', 'vvpost/.keep': '', ...files })) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}

async function compose(dir: string, source: string, language?: string) {
  const ws = await loadWorkspace(join(dir, 'vvpost'))
  return composeDocumentation(ws, await loadFlows(join(dir, 'vvpost')), { source, config: language ? { language } : {}, projectName: 'Agenda' })
}

// Uma agenda inventada no Azure: o site, o Postgres e o armazenamento dos anexos.
const AZURE = `# a agenda
resource "azurerm_resource_group" "agenda" {
  name     = "rg-agenda"
  location = "brazilsouth"
}

resource "azurerm_postgresql_flexible_server" "banco" {
  name                = "agenda-pg"
  resource_group_name = azurerm_resource_group.agenda.name
}

resource "azurerm_storage_account" "anexos" {
  name = "agendaanexos" # { não conta
}

resource "azurerm_linux_web_app" "site" {
  name = "agenda-\${var.ambiente}"
  resource_group_name = azurerm_resource_group.agenda.name
  app_settings = {
    BANCO   = azurerm_postgresql_flexible_server.banco.fqdn
    ANEXOS  = azurerm_storage_account.anexos.primary_blob_endpoint
  }
}
`

// Um cadastro inventado em SAM: a API, a função com a pasta do código, a tabela e a fila.
const SAM = `AWSTemplateFormatVersion: '2010-09-09'
Transform: AWS::Serverless-2016-10-31
Resources:
  CadastroApi:
    Type: AWS::Serverless::Api
    Properties:
      StageName: prod
  CadastroFunction:
    Type: AWS::Serverless::Function
    Properties:
      CodeUri: ./src/Cadastro/
      Handler: Cadastro::Cadastro.Function::Handler
      Environment:
        Variables:
          TABELA: !Ref CadastroTable
          FILA: !GetAtt AvisosQueue.Arn
      Events:
        Post:
          Type: Api
          Properties:
            RestApiId: !Ref CadastroApi
            Path: /cadastros
            Method: post
  CadastroTable:
    Type: AWS::DynamoDB::Table
    Properties:
      TableName: cadastros
  AvisosQueue:
    Type: AWS::SQS::Queue
Outputs:
  Url:
    Value: !Sub https://\${CadastroApi}.execute-api.amazonaws.com/prod
`

describe('a infraestrutura como código vira fato', () => {
  it('Terraform: cada resource pelo endereço, com o tipo e as referências a outros recursos do arquivo', () => {
    const found = infraResources('infra/main.tf', AZURE)
    expect(found.map((r) => `${r.name} ${r.line}`)).toEqual([
      'azurerm_resource_group.agenda 2',
      'azurerm_postgresql_flexible_server.banco 7',
      'azurerm_storage_account.anexos 12',
      'azurerm_linux_web_app.site 16'
    ])
    expect(found[3]!.refs.sort()).toEqual(['azurerm_postgresql_flexible_server.banco', 'azurerm_resource_group.agenda', 'azurerm_storage_account.anexos'])
    expect(found[3]!.type).toBe('azurerm_linux_web_app')
  })

  it('SAM em YAML: o id lógico, o Type do primeiro nível (não o do evento), o CodeUri e !Ref/!GetAtt', () => {
    const found = infraResources('cadastro/template.yaml', SAM)
    expect(found.map((r) => `${r.name} ${r.type}`)).toEqual([
      'CadastroApi AWS::Serverless::Api',
      'CadastroFunction AWS::Serverless::Function',
      'CadastroTable AWS::DynamoDB::Table',
      'AvisosQueue AWS::SQS::Queue'
    ])
    const fn = found[1]!
    expect(fn.codeUri).toBe('./src/Cadastro/')
    expect(fn.refs.sort()).toEqual(['AvisosQueue', 'CadastroApi', 'CadastroTable'])
    expect(fn.line).toBe(8)
  })

  it('CloudFormation em JSON (serverless.template) e arquivos que não são template', () => {
    const json = JSON.stringify({ AWSTemplateFormatVersion: '2010-09-09', Resources: { Fotos: { Type: 'AWS::S3::Bucket' }, Gerar: { Type: 'AWS::Lambda::Function', Properties: { Environment: { Variables: { B: { Ref: 'Fotos' } } } } } } }, null, 2)
    expect(infraResources('serverless.template', json).map((r) => `${r.name} ${r.type} ${r.refs.join(',')}`)).toEqual(['Fotos AWS::S3::Bucket ', 'Gerar AWS::Lambda::Function Fotos'])
    // Um YAML qualquer com o nome parecido, sem AWS::, não é template; nem um JSON quebrado.
    expect(infraResources('template.yaml', 'Resources:\n  X:\n    Type: Coisa\n')).toEqual([])
    expect(infraResources('serverless.template', '{ "AWSTemplateFormatVersion": ')).toEqual([])
    expect(infraResources('app/config.yaml', SAM)).toEqual([])
  })

  it('o papel de cada tipo no C4', () => {
    expect(infraRole('aws_lambda_function')).toEqual({ role: 'app', tech: 'AWS Lambda' })
    expect(infraRole('AWS::ApiGatewayV2::Api')?.role).toBe('api')
    expect(infraRole('azurerm_postgresql_flexible_server')?.role).toBe('database')
    expect(infraRole('azurerm_storage_account')?.role).toBe('storage')
    expect(infraRole('aws_sqs_queue')?.role).toBe('queue')
    expect(infraRole('azurerm_resource_group')).toBeNull()
  })

  it('a única aplicação do código e a única da infraestrutura sem pasta são o mesmo contêiner', () => {
    const infra = infraResources('infra/main.tf', AZURE).map((r) => ({ ...r, file: 'infra/main.tf' }))
    const merged = withInfra([{ name: 'Agenda', kind: 'app', dir: 'src', tech: '.NET', dependsOn: [] }], infra)
    expect(merged.map((c) => `${c.kind} ${c.name} ${c.dir ?? '-'} ${c.tech} [${c.dependsOn.join(',')}]`)).toEqual([
      'database banco - Azure PostgreSQL []',
      'database anexos - Azure Storage []',
      'app site src .NET · Azure App Service [banco,anexos]'
    ])
  })
})

describe('a infraestrutura nas páginas', () => {
  it('a citação infra: vira o nome; a que sumiu é erro', async () => {
    const dir = repo({ 'infra/main.tf': AZURE })
    const { markdown, diagnostics } = await compose(dir, '# Infra\n\nO `infra:azurerm_linux_web_app.site` roda a agenda; o `infra:azurerm_redis_cache.cache` não existe.\n')
    expect(markdown).toContain('O `azurerm_linux_web_app.site` roda a agenda')
    expect(diagnostics.map((d) => `${d.severity} ${d.message}`)).toEqual([expect.stringMatching(/^error a página cita infra:azurerm_redis_cache\.cache, que não existe mais no código/)])
  })

  it('{{> facts infra}} lista os recursos com o tipo', async () => {
    const dir = repo({ 'cadastro/template.yaml': SAM })
    const { markdown } = await compose(dir, '{{> facts infra}}\n')
    expect(markdown).toContain('CadastroFunction')
    expect(markdown).toContain('AWS::Serverless::Function')
    expect(markdown).toContain('cadastro/template.yaml')
  })

  it('{{> c4 conteineres}} com Terraform: o site com o banco e o armazenamento, no lugar do projeto', async () => {
    const dir = repo({ 'infra/main.tf': AZURE })
    const { markdown, diagnostics } = await compose(dir, '{{> c4 conteineres}}\n')
    expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([])
    expect(markdown).toContain('Container(k0, "site", "Azure App Service", "")')
    expect(markdown).not.toContain('"Agenda", ""')
    expect(markdown).toContain('ContainerDb(d0, "banco", "Azure PostgreSQL", "")')
    expect(markdown).toContain('ContainerDb(d1, "anexos", "Azure Storage", "")')
    expect(markdown).toContain('Rel(k0, d0, "Lê e grava")')
    expect(markdown).toContain('Rel(k0, d1, "Lê e grava")')
    expect(markdown).not.toContain('rg-agenda')
  })

  it('{{> c4 conteineres}} com SAM: a API encaminha para a função, que grava na tabela e enfileira', async () => {
    const dir = repo({ 'cadastro/template.yaml': SAM, 'cadastro/src/Cadastro/Function.cs': 'public class Function { }\n' })
    const { markdown } = await compose(dir, '{{> c4 conteineres}}\n')
    expect(markdown).toContain('Container(k0, "CadastroApi", "API Gateway", "")')
    expect(markdown).toContain('Container(k1, "CadastroFunction", "AWS Lambda", "")')
    expect(markdown).toContain('ContainerDb(d0, "CadastroTable", "DynamoDB", "")')
    expect(markdown).toMatch(/ContainerQueue\(q\d, "AvisosQueue", "Amazon SQS", ""\)/)
    expect(markdown).toContain('Rel(k0, k1, "Encaminha", "HTTPS")')
    expect(markdown).toContain('Rel(k1, d0, "Lê e grava")')
    expect(markdown).toMatch(/Rel\(k1, q\d, "Enfileira e consome"\)/)
    const en = await compose(dir, '{{> c4 containers}}\n', 'en')
    expect(en.markdown).toContain('Rel(k0, k1, "Forwards", "HTTPS")')
  })
})
