import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/**
 * As liberações que a pessoa deu ao agente para instalar plugins (install_plugins), como no Claude Code: só desta
 * vez, nesta conversa (até o app fechar) ou sempre (gravado no userData). Só a pessoa liberta: pelo diálogo do app ou
 * pela tela MCP & IA, nunca por uma ferramenta; voltar a perguntar esquece tudo.
 */

export type GrantScope = 'once' | 'conversation' | 'always'
export type GrantMode = 'ask' | 'always'

export class AgentGrants {
  private conversations = new Set<string>()
  private always: boolean | null = null

  constructor(private readonly file: string) {}

  private async load(): Promise<boolean> {
    if (this.always === null) {
      try {
        this.always = (JSON.parse(await readFile(this.file, 'utf8')) as { installPlugins?: unknown }).installPlugins === 'always'
      } catch {
        this.always = false
      }
    }
    return this.always
  }

  async state(): Promise<{ installPlugins: GrantMode; conversations: number }> {
    return { installPlugins: (await this.load()) ? 'always' : 'ask', conversations: this.conversations.size }
  }

  /** A liberação que vale para esta chamada, ou null: perguntar. */
  async allowed(conversation: string | undefined): Promise<'always' | 'conversation' | null> {
    if (await this.load()) return 'always'
    return conversation && this.conversations.has(conversation) ? 'conversation' : null
  }

  async grant(scope: GrantScope, conversation: string | undefined): Promise<void> {
    if (scope === 'conversation' && conversation) this.conversations.add(conversation)
    if (scope === 'always') await this.save(true)
  }

  /** Voltar a perguntar: esquece o sempre e as conversas liberadas. */
  async reset(): Promise<void> {
    this.conversations.clear()
    await this.save(false)
  }

  private async save(always: boolean): Promise<void> {
    this.always = always
    await mkdir(dirname(this.file), { recursive: true })
    await writeFile(this.file, `${JSON.stringify({ installPlugins: always ? 'always' : 'ask' }, null, 2)}\n`, 'utf8')
  }
}
