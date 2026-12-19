// i18n-ignore-file: local MCP transport
export async function editorCall(
  port: number,
  token: string,
  name: string,
  args: Record<string, unknown>,
  signal: AbortSignal
): Promise<Record<string, unknown>> {
  const url = 'http://127.0.0.1:' + port + '/mcp'
  let session = ''
  const headers = () => ({
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    Authorization: 'Bearer ' + token,
    ...(session && { 'Mcp-Session-Id': session }),
    'MCP-Protocol-Version': '2025-06-18'
  })
  const send = async (method: string, params: Record<string, unknown>, id?: number | string) => {
    const r = await fetch(url, {
      method: 'POST',
      headers: headers(),
      redirect: 'error',
      signal,
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params })
    })
    if (!r.ok) throw Error('Editor unavailable')
    if (id === undefined) {
      await r.body?.cancel()
      return
    }
    if (id === 1) session = r.headers.get('Mcp-Session-Id') ?? ''
    const reader = r.body?.getReader()
    if (!reader || !r.headers.get('content-type')?.startsWith('application/json')) throw Error('Expected JSON')
    const chunks: Uint8Array[] = []
    let size = 0
    for (;;) {
      const part = await reader.read()
      if (part.done) break
      if ((size += part.value.length) > 65536) {
        await reader.cancel()
        throw Error('Response too large')
      }
      chunks.push(part.value)
    }
    const reply = JSON.parse(Buffer.concat(chunks).toString())
    if (reply.id !== id || reply.jsonrpc !== '2.0' || reply.error || !reply.result || reply.result.isError)
      throw Error('Editor refused operation')
    return reply.result
  }
  try {
    const init = await send(
      'initialize',
      {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'VVPost', version: '1' }
      },
      1
    )
    if (init.protocolVersion !== '2025-06-18') throw Error('Unsupported version')
    await send('notifications/initialized', {})
    const id = typeof args.id === 'string' ? args.id : 2
    const cancel = () => {
      void fetch(url, {
        method: 'POST',
        headers: headers(),
        redirect: 'error',
        signal: AbortSignal.timeout(2000),
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'notifications/cancelled',
          params: { requestId: id }
        })
      })
        .then((r) => r.body?.cancel())
        .catch(() => {})
    }
    signal.addEventListener('abort', cancel, { once: true })
    const result = await send('tools/call', { name, arguments: args }, id).finally(() => signal.removeEventListener('abort', cancel))
    return result.structuredContent ?? JSON.parse(result.content[0].text)
  } finally {
    if (session)
      await fetch(url, {
        method: 'DELETE',
        headers: headers(),
        redirect: 'error',
        signal: AbortSignal.timeout(1500)
      })
        .then((r) => r.body?.cancel())
        .catch(() => {})
  }
}
