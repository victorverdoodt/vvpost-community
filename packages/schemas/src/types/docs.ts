/* Arquivo gerado por scripts/generate-types.mjs. Não edite à mão: altere o schema e rode npm run generate. */

/**
 * Modelo da documentação do projeto, em vvpost.docs.json na raiz do workspace: o documento-fonte em Markdown (com trechos gerados e de outras docs) e o formato aplicado à visualização e ao PDF de qualquer nível (logo, capa, cabeçalho, rodapé, cores, página).
 */
export interface DocsConfig {
  /**
   * URL do schema, usada por editores para autocomplete.
   */
  $schema?: string
  /**
   * Documento-fonte em Markdown, relativo ao workspace. Padrão: docs/projeto.md.
   */
  source?: string
  /**
   * Idioma nativo da documentação (BCP 47: pt-BR, en, es). As traduções ficam ao lado, em pagina.<idioma>.md. Padrão: pt-BR.
   */
  language?: string
  /**
   * Título do documento do projeto. Padrão: "Documentação de <projeto>".
   */
  title?: string
  subtitle?: string
  /**
   * Versão do documento, na capa e em {{version}}.
   */
  version?: string
  /**
   * Organização ou equipe, na capa e em {{organization}}.
   */
  organization?: string
  /**
   * Imagem do logo (PNG, JPEG, SVG, WebP ou GIF, até 1 MB), relativa ao workspace.
   */
  logo?: string
  /**
   * Capa do documento do projeto, com logo, título, subtítulo, organização, versão e data.
   */
  cover?: boolean
  /**
   * Sumário no início do documento do projeto.
   */
  toc?: boolean
  /**
   * Numera as seções (1, 1.1, 1.1.1) no documento do projeto.
   */
  numberHeadings?: boolean
  /**
   * Arquivos do repositório gerados pelo projeto (vvpost docs files): cada .md da pasta pages vira o arquivo no mesmo caminho relativo à raiz, com as diretivas no lugar e os diagramas Mermaid como imagem. Com --check, o CI confere que os arquivos estão em dia.
   */
  repository?: {
    /**
     * Pasta do workspace com as páginas-fonte, no mesmo desenho do repositório (ex.: docs/repo: docs/repo/README.md gera README.md).
     */
    pages: string
    /**
     * Raiz do repositório, relativa ao workspace, onde os arquivos são gravados. Tem de conter o workspace.
     */
    root?: string
    /**
     * Como os diagramas Mermaid saem: imagem SVG, PNG (com o código numa seção recolhida) ou só o código.
     */
    diagrams?: 'svg' | 'png' | 'code'
    /**
     * Pasta das imagens dos diagramas, relativa à raiz do repositório. O VVPost é dono dela: o que não é gerado sai.
     */
    assets?: string
    /**
     * Comentário HTML na primeira linha de cada arquivo gerado, com a página-fonte (o GitHub não mostra).
     */
    banner?: boolean
  }
  /**
   * Onde está o código que a documentação descreve, quando a documentação fica num repositório separado. Sem ele, o código é o repositório Git que contém o workspace.
   */
  code?: {
    /**
     * Pasta do repositório do código, relativa ao workspace ou absoluta (ex.: ../meu-backend). Os fatos, o contrato, o codemap, o lint e o sync pelo diff (vvpost sync --code, sync_code) leem e comparam o código ali.
     */
    root: string
  }
  /**
   * Nome do modelo de documentação aplicado por último (ex.: C4, arc42), mostrado no estilo da documentação. Não muda o documento.
   */
  methodology?: string
  /**
   * Fatos do backend declarados pelo projeto: padrões caseiros que viram fatos citáveis (`<tipo>:<nome>`) e fatos das fontes embutidas que não são do projeto. Valem para a citação, o lint, a busca, o sync pelo diff e a medida de cobertura.
   */
  facts?: {
    /**
     * Padrões do projeto: um fato por casamento da expressão.
     *
     * @maxItems 100
     */
    patterns?: {
      /**
       * Tipo do fato: um dos embutidos (permission, config, job, queue, table, error...) ou um novo (flag, secao), citado como `<tipo>:<nome>`.
       */
      kind: string
      /**
       * Expressão regular (JavaScript) procurada no texto de cada arquivo.
       */
      regex: string
      /**
       * O grupo da expressão com o nome do fato: número ou nome do grupo. Padrão: 1 (o casamento inteiro, sem grupo).
       */
      name?: number | string
      /**
       * Detalhe do fato, no {{> facts}}: texto fixo, com $1, $2 ou $<nome> para os grupos.
       */
      detail?: string
      /**
       * Glob dos arquivos lidos, relativo à raiz do repositório (src/** /*.cs). Padrão: os arquivos de código.
       */
      files?: string | [string, ...string[]]
      /**
       * Flags da expressão além do g (i, m, s, u).
       */
      flags?: string
      /**
       * Atributos do objeto no contrato do backend, com $1, $2 ou $<nome> em cada texto.
       */
      attributes?: {
        [k: string]: string
      }
      /**
       * Ligações com outros objetos (rel e a citação do outro lado).
       *
       * @maxItems 10
       */
      links?:
        | []
        | [
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            }
          ]
        | [
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            }
          ]
        | [
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            }
          ]
        | [
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            }
          ]
        | [
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            }
          ]
        | [
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            }
          ]
        | [
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            }
          ]
        | [
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            }
          ]
        | [
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            }
          ]
        | [
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            },
            {
              rel: string
              /**
               * A citação do outro lado, com os grupos: table:$2.
               */
              to: string
            }
          ]
    }[]
    /**
     * Marcadores de acesso do projeto: o que uma rota exige quando a cadeia, os atributos ou o middleware dela casam com a expressão (`.ExigePaciente(Secao.X)` exige `secao:X`). Valem para o {{> access}} e o lint de rota sem política (code-route-unprotected).
     *
     * @maxItems 100
     */
    access?: {
      /**
       * Expressão regular (JavaScript) procurada na cadeia da rota, nos atributos ou nas anotações dela e no grupo.
       */
      regex: string
      /**
       * A exigência, `<tipo>:<nome>` com $1, $2 ou $<nome> para os grupos: `secao:$1`, `permission:$1` (a constante vira o código da permissão), `role:Medico`.
       */
      requires?: string
      /**
       * O marcador exige login (sem nome de política).
       */
      authenticated?: boolean
      /**
       * O marcador libera a rota sem login.
       */
      anonymous?: boolean
      /**
       * Flags da expressão além do g (i, m, s, u).
       */
      flags?: string
    }[]
    /**
     * Papéis do projeto para a matriz do {{> access}}: cada papel com as exigências que ele satisfaz (`permission:equipe.*`, `secao:*`, `policy:Admin`; * vale qualquer trecho). Os papéis do código (`[Authorize(Roles)]`, `RequireRole`, `hasRole`) entram sozinhos.
     */
    roles?: {
      /**
       * @maxItems 200
       */
      [k: string]: string[]
    }
    /**
     * Fatos que não são do projeto (uma interface IJob própria lida como job do Quartz): saem da citação, da busca, do sync e da cobertura.
     *
     * @maxItems 100
     */
    exclude?: {
      /**
       * Só deste tipo.
       */
      kind?: string
      /**
       * Expressão regular que casa com o nome inteiro do fato.
       */
      name?: string
      /**
       * Glob dos arquivos onde o fato está.
       */
      files?: string | [string, ...string[]]
    }[]
  }
  theme?: {
    /**
     * Cor de destaque: linhas dos títulos, citações e capa.
     */
    primary?: string
    /**
     * Cor dos títulos.
     */
    heading?: string
    /**
     * Cor do texto.
     */
    text?: string
    /**
     * Fonte do texto.
     */
    font?: 'sans' | 'serif' | 'mono'
    /**
     * Fonte dos títulos. Padrão: a do texto.
     */
    headingFont?: 'sans' | 'serif' | 'mono'
    tokens?: DocsThemeTokens
  }
  page?: {
    size?: 'A4' | 'Letter' | 'Legal'
    orientation?: 'portrait' | 'landscape'
    margins?: 'narrow' | 'normal' | 'wide'
  }
  header?: DocsBand
  footer?: DocsBand
  design?: DocsDesign
}
/**
 * Cores e fontes do PDF, da visualização e do site lidas do arquivo de tokens da marca (brand/*.tokens.json). Cada campo é o nome de um token; sem o campo, vale o nome de costume (color.primary, color.heading, color.text, font.body, font.heading). Uma cor ou fonte escrita no theme ganha do token.
 */
export interface DocsThemeTokens {
  /**
   * Token da cor de destaque. Padrão: color.primary, color.accent ou color.brand.
   */
  primary?: string
  /**
   * Token da cor dos títulos. Padrão: color.heading, senão a do texto.
   */
  heading?: string
  /**
   * Token da cor do texto. Padrão: color.text, color.fg ou color.foreground.
   */
  text?: string
  /**
   * Token (fontFamily) da fonte do texto. Padrão: font.body, font.text, font.ui ou font.sans.
   */
  font?: string
  /**
   * Token (fontFamily) da fonte dos títulos. Padrão: font.heading ou font.display, senão a do texto.
   */
  headingFont?: string
  /**
   * Modo do arquivo de tokens (ex.: light). Padrão: o valor de $value; o papel do PDF é branco, então use o modo claro quando o padrão for escuro.
   */
  mode?: string
}
/**
 * Cabeçalho ou rodapé de cada página (sem rodapé no arquivo: título à esquerda e página à direita). Texto à esquerda, ao centro e à direita, com {{title}}, {{subtitle}}, {{project}}, {{version}}, {{organization}}, {{date}}, {{page}} e {{pages}}.
 */
export interface DocsBand {
  left?: string
  center?: string
  right?: string
  /**
   * Onde o logo entra na faixa.
   */
  logo?: 'left' | 'right' | 'none'
}
/**
 * Design próprio do documento: folha de estilo, fontes, capa e moldura das páginas, aplicados igual na Página paginada e no PDF. O documento é escrito em páginas (::: pagina) e nos blocos do design (::: classe, {.classe} antes do bloco, :nome[texto]{.classe}, ```chamadas). Os caminhos são relativos ao workspace; com / na frente, do Compartilhado; com plugin:<id>/ na frente, da pasta que o plugin traz (contributes.docFiles), sem cópia.
 */
export interface DocsDesign {
  /**
   * Folha de estilo (.css). Sem @import, sem url() e sem HTML: as fontes entram por fonts e as imagens pelo documento.
   */
  css?: string
  /**
   * Fontes empacotadas (.woff2, .woff, .ttf ou .otf, até 2 MB cada), embutidas no PDF e na Página paginada.
   *
   * @maxItems 16
   */
  fonts?:
    | []
    | [
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        }
      ]
    | [
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        }
      ]
    | [
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        }
      ]
    | [
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        }
      ]
    | [
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        }
      ]
    | [
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        }
      ]
    | [
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        }
      ]
    | [
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        }
      ]
    | [
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        }
      ]
    | [
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        }
      ]
    | [
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        }
      ]
    | [
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        }
      ]
    | [
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        }
      ]
    | [
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        }
      ]
    | [
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        }
      ]
    | [
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        },
        {
          /**
           * Nome da família, como a folha de estilo usa.
           */
          family: string
          file: string
          /**
           * Peso (400) ou faixa de peso da fonte variável (100 900).
           */
          weight?: string
          style?: 'normal' | 'italic'
        }
      ]
  /**
   * HTML da capa (.html), sem script. Espaços: {{title}}, {{subtitle}}, {{version}}, {{date}}, {{campo}} do cabeçalho do documento (capa.titulo: ...), {{campo|padrão}} e {{> figura vista=lado}}.
   */
  cover?: string
  /**
   * HTML da moldura de cada página (.html), com {{conteudo}} no lugar do texto da página, {{secao}}, {{page}} e os mesmos espaços da capa.
   */
  frame?: string
  /**
   * Pasta de ícones .svg, usados no texto como :icone[nome].
   */
  icons?: string
}
