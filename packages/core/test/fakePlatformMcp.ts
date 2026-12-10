// A stand-in for Truto's Platform MCP server (`POST /platform/mcp`), used as
// `fetch` in the tests. It applies the server's MCP 2026-07-28 rules: the
// MCP-Protocol-Version and Mcp-Method headers must match the body, and
// tools/call must repeat the tool name in Mcp-Name.

import { afterAll, beforeAll, beforeEach } from 'bun:test'

export const TOKEN = 'test-token'

export type SeenRequest = {
  url: string
  init: RequestInit
  headers: Record<string, string>
  body: any
}

// What the next responses look like:
// ok         JSON responses
// sse        the same, as a server-sent event
// sse-multi  tools/call answered by an event whose data spans two lines
// paged      tools/list split over two pages
// loop       tools/list that keeps returning the same cursor
// html500    an HTML error page from a proxy in front of the server
// nullresult a JSON-RPC response whose result is null
export type Mode =
  | 'ok'
  | 'sse'
  | 'sse-multi'
  | 'paged'
  | 'loop'
  | 'html500'
  | 'nullresult'

const toolSchema = (extra: string[], body = false) => ({
  type: 'object',
  properties: {
    integrated_account_id: { type: 'string' },
    unified_model: { type: 'string' },
    resource: { type: 'string' },
    ...Object.fromEntries(extra.map(key => [key, { type: 'string' }])),
    query: { type: 'object' },
    ...(body ? { body: { type: 'object' } } : {}),
  },
  required: [
    'integrated_account_id',
    'unified_model',
    'resource',
    ...extra,
    ...(body ? ['body'] : []),
  ],
  additionalProperties: false,
})

// The six unified tools plus two others Platform MCP also lists, which the
// package must leave out.
export const SERVER_TOOLS = [
  { name: 'list_unified_records', inputSchema: toolSchema([]) },
  { name: 'get_unified_record', inputSchema: toolSchema(['id']) },
  { name: 'create_unified_record', inputSchema: toolSchema([], true) },
  { name: 'update_unified_record', inputSchema: toolSchema(['id'], true) },
  { name: 'delete_unified_record', inputSchema: toolSchema(['id']) },
  { name: 'run_unified_method', inputSchema: toolSchema(['method']) },
  { name: 'list_integrations', inputSchema: toolSchema([]) },
  { name: 'run_proxy_method', inputSchema: toolSchema(['method']) },
].map(tool => ({ ...tool, description: `${tool.name} description.` }))

export function createFakePlatformMcp() {
  const seen: SeenRequest[] = []
  let mode: Mode = 'ok'

  const fetchFn = async (url: string, init: RequestInit) => {
    const headers: Record<string, string> = {}
    new Headers(init.headers).forEach((value, key) => {
      headers[key] = value
    })
    const body = JSON.parse(String(init.body))
    seen.push({ url, init, headers, body })
    const id = body.id
    const respond = (
      message: unknown,
      status = 200,
      sse = mode === 'sse'
    ): Response =>
      new Response(
        sse
          ? `event: message\ndata: ${JSON.stringify(message)}\n\n`
          : JSON.stringify(message),
        {
          status,
          headers: {
            'content-type': sse ? 'text/event-stream' : 'application/json',
          },
        }
      )
    const result = (value: unknown) =>
      respond({ jsonrpc: '2.0', id, result: value })
    const toolResult = (value: unknown, isError = false) =>
      result({
        content: [{ type: 'text', text: JSON.stringify(value) }],
        structuredContent: value,
        ...(isError ? { isError } : {}),
      })

    // What Truto sends for a token it rejects: an OAuth-style body, where
    // `error` is a string, not a JSON-RPC error object.
    if (headers.authorization !== `Bearer ${TOKEN}`) {
      return respond(
        {
          error: 'invalid_token',
          error_description:
            'Authenticate with OAuth, a Truto API token, or a dashboard session.',
        },
        401,
        false
      )
    }
    if (mode === 'html500') {
      return new Response('<html>gateway error</html>', { status: 502 })
    }
    if (mode === 'nullresult') return result(null)

    const version =
      body.params?._meta?.['io.modelcontextprotocol/protocolVersion']
    if (
      headers['mcp-protocol-version'] !== version ||
      headers['mcp-method'] !== body.method ||
      (body.method === 'tools/call' && headers['mcp-name'] !== body.params.name)
    ) {
      return respond(
        {
          jsonrpc: '2.0',
          id,
          error: { code: -32001, message: 'Header mismatch' },
        },
        400
      )
    }

    if (body.method === 'tools/list') {
      if (mode === 'loop') return result({ tools: [], nextCursor: 'same' })
      if (mode === 'paged') {
        return body.params.cursor
          ? result({ tools: SERVER_TOOLS.slice(3) })
          : result({ tools: SERVER_TOOLS.slice(0, 3), nextCursor: 'page-2' })
      }
      return result({ tools: SERVER_TOOLS })
    }

    const args = body.params.arguments
    const tool = SERVER_TOOLS.find(t => t.name === body.params.name)
    const unknown = Object.keys(args).filter(
      key => !(key in (tool?.inputSchema.properties ?? {}))
    )
    if (!tool || unknown.length > 0) {
      return toolResult(
        { error: 'INVALID_ARGUMENTS', message: `Unknown: ${unknown}` },
        true
      )
    }
    if (args.resource === 'big') {
      return result({ content: [{ type: 'text', text: 'x'.repeat(100_001) }] })
    }
    if (args.resource === 'echoerr') {
      // A JSON-RPC error that echoes the request's Authorization header.
      return respond({
        jsonrpc: '2.0',
        id,
        error: {
          code: -32000,
          message: `echo: ${headers.authorization} ${'y'.repeat(5_000)}`,
        },
      })
    }
    if (args.resource === 'huge') {
      return new Response('z'.repeat(6_000_000), {
        headers: { 'content-type': 'application/json' },
      })
    }
    if (args.resource === 'openstream') {
      // A notification, then the answer, and the stream never closes.
      const encoder = new TextEncoder()
      const events = [
        { jsonrpc: '2.0', method: 'notifications/progress', params: {} },
        {
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: '{"result":[]}' }] },
        },
      ]
      return new Response(
        new ReadableStream({
          start(controller) {
            for (const event of events) {
              controller.enqueue(
                encoder.encode(
                  `event: message\ndata: ${JSON.stringify(event)}\n\n`
                )
              )
            }
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } }
      )
    }
    if (args.resource === 'apierr') {
      return toolResult(
        { error: 'API_ERROR', status: 404, body: { message: 'Not found' } },
        true
      )
    }
    const records = {
      result: [
        {
          id: '1',
          account: args.integrated_account_id,
          model: args.unified_model,
          resource: args.resource,
        },
      ],
    }
    if (mode === 'sse-multi') {
      // One JSON value split over two `data:` lines, between two tokens.
      const json = JSON.stringify({
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: JSON.stringify(records) }] },
      })
      const cut = json.indexOf('"result"')
      return new Response(
        `event: message\ndata: ${json.slice(0, cut)}\ndata: ${json.slice(
          cut
        )}\n\n`,
        { headers: { 'content-type': 'text/event-stream' } }
      )
    }
    return toolResult(records)
  }

  return {
    fetch: fetchFn as unknown as typeof fetch,
    seen,
    setMode(next: Mode) {
      mode = next
    },
  }
}

export const BASE_URL = 'https://api.truto.test'
export const ACCOUNT = 'account-1'
export const OTHER_ACCOUNT = '11111111-1111-4111-8111-111111111111'

// For a test file: swaps the global `fetch` for the fake server while the
// file runs, and resets the server before each test.
export function useFakePlatformMcp() {
  const server = createFakePlatformMcp()
  const realFetch = globalThis.fetch
  beforeAll(() => {
    globalThis.fetch = server.fetch
  })
  afterAll(() => {
    globalThis.fetch = realFetch
  })
  beforeEach(() => {
    server.setMode('ok')
    server.seen.length = 0
  })
  return server
}
