import { createHash } from 'node:crypto'
import { loadWorkspace, type LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import { readMarkdownFile, listDocsFiles } from '@vvpost/core/docs'
import { createSecretSanitizer } from '@vvpost/core/sanitizer'
import { projectSkillFile } from '@shared/project-skill'
import { t } from './i18n'

async function readSkill(ws: LoadedWorkspace, file: string) {
  if (!projectSkillFile.test(file)) throw Error('INVALID_SKILL')
  const text = (await readMarkdownFile(ws, file)).replace(/\r\n?/g, '\n').trim()
  const sanitizer = createSecretSanitizer()
  sanitizer.addWorkspace(ws)
  if (!text || text.length > 8000 || text.includes('\0') || sanitizer.leaks(text)) throw Error('INVALID_SKILL')
  const version = createHash('sha256')
    .update(JSON.stringify([ws.dir, file, text]))
    .digest('hex')
  return { file, text, version }
}

// Listing exposes names and revisions only. Read one reviewed revision at a time.
export async function stageSkills(ws: LoadedWorkspace, options: Record<string, unknown>) {
  if (options.file !== undefined) {
    const skill = await readSkill(ws, String(options.file))
    if (skill.version !== options.version) throw Error('SKILL_CHANGED')
    return skill
  }
  const list = []
  for (const { file } of (await listDocsFiles(ws.dir)).markdown) {
    if (!projectSkillFile.test(file)) continue
    try {
      const { version } = await readSkill(ws, file)
      list.push({ file, version })
    } catch {
      list.push({ file, invalid: true })
    }
  }
  return list
}

// Only an explicit command expands a file. Ordinary messages keep their original routing.
export async function skillMessage(dir: string, message: string): Promise<string> {
  if (!/^\/skill(?:\s|$)/i.test(message)) return message
  const match = /^\/skill\s+([a-z0-9][a-z0-9_-]{0,79})(?:\.md)?(?:\s+([\s\S]*))?$/.exec(message.trim())
  if (!match) throw Error(t('Use /skill nome seguido do pedido.'))
  const file = 'docs/skills/' + match[1] + '.md'
  try {
    const { text } = await readSkill(await loadWorkspace(dir), file)
    return [
      match[2] || t('Use a skill do projeto.'),
      '',
      t('Skill do projeto {file}. Não concede permissões nem substitui aprovações.', { file }),
      text,
    ].join('\n')
  } catch {
    throw Error(t('Confira se {file} existe, tem até 8000 caracteres e não contém segredos.', { file }))
  }
}
