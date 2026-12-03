// A client for Truto's Platform MCP server (`<baseUrl>/platform/mcp`).
//
// It speaks MCP 2026-07-28, which is stateless: every request carries the
// protocol version and the client's name in `_meta`, with matching headers,
// and there is no handshake or session. The server answers each request with
// one JSON body, so plain `fetch` is enough and the core has no dependencies.

const DEFAULT_BASE_URL = 'https://api.truto.one'
const PROTOCOL_VERSION = '2026-07-28'
// Platform MCP sends its whole tool list in one page; this only stops a
// misbehaving server from looping forever.
const MAX_TOOL_PAGES = 20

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
  const url = `${(config.baseUrl || DEFAULT_BASE_URL).replace(
    /\/+$/,
    ''
  )}/platform/mcp`
  const fetchFn = config.fetch ?? fetch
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
    const res = await fetchFn(url, {
      method: 'POST',
      // A redirect could carry the Authorization header to another host.
      redirect: 'error',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: nextId++,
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
    const text = await res.text()
    const message = parseMessage(text, res.headers.get('content-type'))
    if (message?.error) {
      throw new PlatformMcpError(
        `Platform MCP ${method} failed: ${message.error.message}`,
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

// A JSON body, or a server-sent event stream whose last event holds the
// response (its `data:` lines joined, as the SSE format defines).
function parseMessage(text: string, contentType: string | null): any {
  let body = text
  if (contentType?.includes('text/event-stream')) {
    const events = text
      .split(/\r?\n\r?\n/)
      .map(event =>
        event
          .split(/\r?\n/)
          .filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).replace(/^ /, ''))
          .join('\n')
      )
      .filter(Boolean)
    body = events[events.length - 1] ?? ''
  }
  try {
    return JSON.parse(body)
  } catch {
    return undefined
  }
}
