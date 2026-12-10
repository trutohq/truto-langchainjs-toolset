// A client for Truto's Platform MCP server (`<baseUrl>/platform/mcp`).
//
// It speaks MCP 2026-07-28, which is stateless: every request carries the
// protocol version and the client's name in `_meta`, with matching headers,
// and there is no handshake or session. The server answers each request with
// one JSON body (or one server-sent event), so plain `fetch` is enough and the
// core has no dependencies.

const DEFAULT_BASE_URL = 'https://api.truto.one'
const PROTOCOL_VERSION = '2026-07-28'
// Platform MCP sends its whole tool list in one page; this only stops a
// misbehaving server from looping forever.
const MAX_TOOL_PAGES = 20
// A unified call waits on the app behind it; past this the request is dropped.
const REQUEST_TIMEOUT_MS = 120_000
// Results over 100,000 characters are refused anyway; this stops a huge or
// endless response from filling memory first.
const MAX_BODY_BYTES = 5_000_000
// An error message from the server reaches the model, so it is kept short.
const MAX_ERROR_CHARS = 1_000
// Characters a header value can't hold. Node's fetch puts the whole value in
// its error, which would print the token.
const INVALID_HEADER_CHARS = /[\u0000-\u0008\u000a-\u001f\u007f]/

export type JsonSchema = Record<string, any>

export type McpTool = {
  name: string
  title?: string
  description?: string
  inputSchema: JsonSchema
  annotations?: Record<string, unknown>
}

export type McpToolResult = {
  content?: { type: string; text?: string }[]
  structuredContent?: unknown
  isError?: boolean
}

export type PlatformMcpConfig = {
  baseUrl?: string
  token: string
  // Sent as the MCP client name and in the User-Agent, so Truto's logs and
  // dashboards can tell the packages apart.
  clientName: string
  clientVersion: string
  fetch?: typeof fetch
  // Milliseconds before a request is dropped. Only the tests change it; the
  // framework packages don't pass it on.
  timeoutMs?: number
}

export class PlatformMcpError extends Error {
  constructor(
    message: string,
    readonly code?: number,
    readonly data?: unknown
  ) {
    super(message)
    this.name = 'PlatformMcpError'
  }
}

export type PlatformMcpClient = {
  listTools(): Promise<McpTool[]>
  callTool(name: string, args: Record<string, unknown>): Promise<McpToolResult>
}

export function createPlatformMcpClient(
  config: PlatformMcpConfig
): PlatformMcpClient {
  // Trim trailing slashes without a regex: `/\/+$/` backtracks on a long run
  // of slashes.
  let base = config.baseUrl || DEFAULT_BASE_URL
  while (base.endsWith('/')) base = base.slice(0, -1)
  const url = `${base}/platform/mcp`
  const fetchFn = config.fetch ?? fetch
  const timeoutMs = config.timeoutMs ?? REQUEST_TIMEOUT_MS
  if (INVALID_HEADER_CHARS.test(config.token)) {
    throw new PlatformMcpError(
      'The Truto API token contains a line break or another control character'
    )
  }
  const clientInfo = { name: config.clientName, version: config.clientVersion }
  let nextId = 1

  async function request(
    method: string,
    params: Record<string, unknown>,
    // `tools/call` repeats the tool name in the Mcp-Name header.
    name?: string
  ): Promise<any> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${config.token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': PROTOCOL_VERSION,
      'Mcp-Method': method,
      'User-Agent': `${config.clientName}/${config.clientVersion}`,
    }
    if (name !== undefined) headers['Mcp-Name'] = name
    const id = nextId++
    const signal = AbortSignal.timeout(timeoutMs)
    let message: any
    let res: Response
    try {
      res = await fetchFn(url, {
        method: 'POST',
        // A redirect could carry the Authorization header to another host.
        redirect: 'error',
        signal,
        headers,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id,
          method,
          params: {
            ...params,
            _meta: {
              'io.modelcontextprotocol/protocolVersion': PROTOCOL_VERSION,
              'io.modelcontextprotocol/clientInfo': clientInfo,
            },
          },
        }),
      })
      message = await readMessage(res, id)
    } catch (error) {
      if (signal.aborted) {
        throw new PlatformMcpError(
          `Platform MCP ${method} timed out after ${timeoutMs / 1000} seconds`
        )
      }
      throw error
    }
    // Only a JSON-RPC error object. A rejected token gets an OAuth-style body
    // whose `error` is a string; that falls through to the HTTP status.
    if (message?.error && typeof message.error === 'object') {
      throw new PlatformMcpError(
        `Platform MCP ${method} failed: ${errorText(message.error.message)}`,
        message.error.code,
        message.error.data
      )
    }
    // The body is left out of the message, which can reach the model: a proxy
    // in front of `baseUrl` could echo the request back.
    if (!res.ok || !message?.result || typeof message.result !== 'object') {
      throw new PlatformMcpError(
        `Platform MCP ${method} failed with HTTP ${res.status}`
      )
    }
    return message.result
  }

  // The token never goes into an error, even if the server echoes it.
  function errorText(value: unknown): string {
    let text = String(value ?? '')
    if (config.token) text = text.split(config.token).join('[token]')
    return text.length > MAX_ERROR_CHARS
      ? `${text.slice(0, MAX_ERROR_CHARS)}…`
      : text
  }

  return {
    async listTools() {
      const tools: McpTool[] = []
      const cursors = new Set<string>()
      let cursor: string | undefined
      for (let page = 0; page < MAX_TOOL_PAGES; page++) {
        const result = await request('tools/list', cursor ? { cursor } : {})
        tools.push(...(Array.isArray(result.tools) ? result.tools : []))
        cursor =
          typeof result.nextCursor === 'string' ? result.nextCursor : undefined
        if (!cursor) return tools
        if (cursors.has(cursor)) break
        cursors.add(cursor)
      }
      throw new PlatformMcpError('Platform MCP tools/list did not finish')
    },
    callTool(name, args) {
      return request('tools/call', { name, arguments: args }, name)
    },
  }
}

// Reads the response for request `id`: a JSON body, or the first server-sent
// event that answers it (its `data:` lines joined, as the SSE format defines).
// A stream that stays open is read only until that event arrives, and no
// body is read past MAX_BODY_BYTES.
async function readMessage(res: Response, id: number): Promise<any> {
  const isStream = (res.headers.get('content-type') ?? '').includes(
    'text/event-stream'
  )
  const reader = res.body?.getReader()
  if (!reader) return undefined
  const decoder = new TextDecoder()
  let text = ''
  let bytes = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > MAX_BODY_BYTES) {
        throw new PlatformMcpError(
          `Platform MCP response is larger than ${MAX_BODY_BYTES} bytes`
        )
      }
      text += decoder.decode(value, { stream: true })
      if (isStream) {
        const answer = findAnswer(text, id, false)
        if (answer) return answer
      }
    }
  } finally {
    reader.cancel().catch(() => {})
  }
  text += decoder.decode()
  return isStream ? findAnswer(text, id, true) : parseJson(text)
}

// The first complete event in `text` that answers request `id`. At the end of
// the stream the last event may have no trailing blank line, and an answer
// without an id (or the last event) is taken, as before.
function findAnswer(text: string, id: number, ended: boolean): any {
  const parts = text.split(/\r?\n\r?\n/)
  const complete = ended ? parts : parts.slice(0, -1)
  const messages = complete
    .map(event =>
      event
        .split(/\r?\n/)
        .filter(line => line.startsWith('data:'))
        .map(line => line.slice(5).replace(/^ /, ''))
        .join('\n')
    )
    .filter(Boolean)
    .map(parseJson)
    .filter(message => message && typeof message === 'object')
  const answer = messages.find(
    message => message.id === id && ('result' in message || 'error' in message)
  )
  if (answer || !ended) return answer
  return messages[messages.length - 1]
}

function parseJson(text: string): any {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}
