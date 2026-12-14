import { describe, expect, it } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { catFiles, git, GitError, isRepository } from '../src/main/workspace/git'
import { gitFolderState } from '../src/main/workspace/project-git'

// O ENOENT do processo é o mesmo para o executável e para a pasta: a pasta apagada saía como "Git não encontrado".
describe('git numa pasta que não existe', () => {
  const sumida = join(mkdtempSync(join(tmpdir(), 'git-sumida-')), 'nao-existe')

  it('diz que a pasta não existe, com o caminho, e não manda instalar o Git', async () => {
    const err = await git(sumida, ['status']).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(GitError)
    expect((err as GitError).code).toBe('NO_FOLDER')
    expect((err as GitError).message).toContain(sumida)
    expect((err as GitError).message).not.toMatch(/Git não encontrado/)
  })

  it('o cat-file em lote e o isRepository dão o mesmo aviso', async () => {
    await expect(catFiles(sumida, ['HEAD:x'])).rejects.toMatchObject({ code: 'NO_FOLDER' })
    await expect(isRepository(sumida)).rejects.toMatchObject({ code: 'NO_FOLDER' })
  })

  it('o estado da pasta no painel continua só "sem Git", sem erro', async () => {
    expect((await gitFolderState(sumida)).repo).toBe(false)
  })
})
