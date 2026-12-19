import { expect, it, vi } from 'vitest'
import { builderBusy } from '../src/main/containers/builder-activity'

it.each([[0, [], false], [1, [], true], [0, [{ status: 'running' }], true]] as const)(
  'checks local jobs and worker tasks (%i, %j)', async (total, tasks, busy) => {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ total })).mockResolvedValueOnce(Response.json(tasks))
    expect(await builderBusy(8000, request)).toBe(busy)
    expect(request).toHaveBeenCalledWith('http://127.0.0.1:8000/api/queue', expect.objectContaining({ redirect: 'error' }))
  })
it('never treats an unknown response as idle', async () => {
  for (const data of [{}, { total: -1 }, { total: '0' }]) {
    await expect(builderBusy(8000, vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(data)).mockResolvedValueOnce(Response.json([])))).rejects.toThrow()
  }
  await expect(builderBusy(8000, async () => new Response(null, { status: 503 }))).rejects.toThrow()
})
