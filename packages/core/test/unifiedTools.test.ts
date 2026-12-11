import { describe, expect, test } from 'bun:test'
// The shared core: which tools, the pinned account, results and requests.
// Each framework package tests its own wiring on top of this.
import {
  createPlatformMcpClient,
  loadUnifiedTools,
  UNIFIED_TOOL_NAMES,
  type UnifiedTool,
  type UnifiedToolsConfig,
} from '../src'
import {
  ACCOUNT,
  BASE_URL,
  OTHER_ACCOUNT,
  TOKEN,
  useFakePlatformMcp,
} from './fakePlatformMcp'

const server = useFakePlatformMcp()
const config: UnifiedToolsConfig = {
  truto: { token: TOKEN, baseUrl: BASE_URL },
}
const ALL_TOOLS = { ...config, tools: [...UNIFIED_TOOL_NAMES] }
const CLIENT = { name: 'test-client', version: '1.2.3' }

const load = (c: UnifiedToolsConfig = config) =>
  loadUnifiedTools(ACCOUNT, c, CLIENT)
const byName = (tools: UnifiedTool[], name: string) =>
  tools.find(t => t.name === name) as UnifiedTool
const listContacts = async (extra: Record<string, unknown> = {}) => {
  const list = byName(await load(), 'list_unified_records')
  return JSON.parse(
    await list.run({ unified_model: 'crm', resource: 'contacts', ...extra })
  )
}

describe('which tools', () => {
  test('only the read tools by default', async () => {
    const names = (await load()).map(t => t.name).sort()
    expect(names).toEqual(['get_unified_record', 'list_unified_records'])
  })

  test('the write tools when asked for by name', async () => {
    const names = (await load(ALL_TOOLS)).map(t => t.name).sort()
    expect(names).toEqual([...UNIFIED_TOOL_NAMES].sort())
  })

  test('an empty list gives no tools', async () => {
    expect(await load({ ...config, tools: [] })).toEqual([])
  })

  test('refuses a tool that is not a unified tool', async () => {
    await expect(
      load({ ...config, tools: ['run_proxy_method' as any] })
    ).rejects.toThrow('Unknown unified tool: run_proxy_method')
  })

  test('reads a tool list sent over several pages', async () => {
    server.setMode('paged')
    expect(await load(ALL_TOOLS)).toHaveLength(6)
    expect(server.seen.map(r => r.body.params.cursor)).toEqual([
      undefined,
      'page-2',
    ])
  })

  test('stops when the server repeats a cursor', async () => {
    server.setMode('loop')
    await expect(load()).rejects.toThrow('did not finish')
  })
})

describe('the pinned account', () => {
  test('is left out of the schema and sent on every call', async () => {
    const list = byName(await load(), 'list_unified_records')
    expect(list.inputSchema.properties).not.toHaveProperty(
      'integrated_account_id'
    )
    expect(list.inputSchema.required).not.toContain('integrated_account_id')
    expect(list.inputSchema.properties).toHaveProperty('unified_model')
    expect((await listContacts()).result[0].account).toBe(ACCOUNT)
  })

  test('overrides an account argument', async () => {
    const output = await listContacts({ integrated_account_id: OTHER_ACCOUNT })
    expect(output.result[0].account).toBe(ACCOUNT)
  })

  test('cannot be replaced through __proto__', async () => {
    const list = byName(await load(), 'list_unified_records')
    const input = JSON.parse(
      `{"unified_model":"crm","resource":"contacts","__proto__":{"integrated_account_id":"${OTHER_ACCOUNT}"}}`
    )
    expect(await list.run(input)).not.toContain(OTHER_ACCOUNT)
  })

  // The account comes only from the caller, so a query naming it in any
  // form is refused before any request is made.
  test.each([
    { 'integrated_account_id[0]': OTHER_ACCOUNT },
    { '[integrated_account_id]': OTHER_ACCOUNT },
    { 'integrated_account_id[]': OTHER_ACCOUNT },
    { integrated_account_id: OTHER_ACCOUNT },
    { integrated_account_id: { 0: OTHER_ACCOUNT } },
    { '': { integrated_account_id: OTHER_ACCOUNT } },
  ])('refuses a query that names the account: %p', async query => {
    expect((await listContacts({ query })).error).toBe('INVALID_ARGUMENTS')
    expect(server.seen).toHaveLength(1) // only tools/list
  })

  test('refuses a query with more than 100 parameters', async () => {
    const query: Record<string, string> = {}
    for (let i = 0; i < 1000; i++) query[`k${i}`] = 'x'
    expect((await listContacts({ query })).error).toBe('INVALID_ARGUMENTS')
    expect(server.seen).toHaveLength(1)
  })

  test('counts nested query keys', async () => {
    const filter: Record<string, string> = {}
    for (let i = 0; i < 101; i++) filter[`k${i}`] = 'x'
    const output = await listContacts({ query: { filter } })
    expect(output.error).toBe('INVALID_ARGUMENTS')
  })

  test('lets a normal query of 100 parameters through', async () => {
    const query: Record<string, unknown> = { filter: { name: 'a' } }
    for (let i = 0; i < 99; i++) query[`k${i}`] = 'x'
    expect((await listContacts({ query })).result).toHaveLength(1)
    expect(server.seen[1].body.params.arguments.query).toEqual(query)
  })
})

describe('a pinned unified model', () => {
  test('is left out of the schema, described, and sent', async () => {
    const tools = await load({ ...config, unifiedModel: 'ticketing' })
    const list = byName(tools, 'list_unified_records')
    expect(list.inputSchema.properties).not.toHaveProperty('unified_model')
    expect(list.description).toMatch(/The unified model is ticketing\.$/)
    const output = JSON.parse(
      await list.run({ resource: 'tickets', unified_model: 'crm' })
    )
    expect(output.result[0].model).toBe('ticketing')
  })
})

describe('results', () => {
  test("the app's error comes back as text", async () => {
    const output = await listContacts({ resource: 'apierr' })
    expect(output.error).toBe('API_ERROR')
  })

  test('a result over 100,000 characters is refused', async () => {
    const output = await listContacts({ resource: 'big' })
    expect(output.error).toBe('RESULT_TOO_LARGE')
  })

  test.each(['sse', 'sse-multi'] as const)(
    'reads a server-sent event response (%s)',
    async mode => {
      const list = byName(await load(), 'list_unified_records')
      server.setMode(mode)
      const output = await list.run({ unified_model: 'crm', resource: 'x' })
      expect(JSON.parse(output).result).toHaveLength(1)
    }
  )

  test.each(['html500', 'nullresult'] as const)(
    'a failed request comes back as text without the body (%s)',
    async mode => {
      const list = byName(await load(), 'list_unified_records')
      server.setMode(mode)
      const output = await list.run({ unified_model: 'crm', resource: 'x' })
      expect(JSON.parse(output).error).toBe('TOOL_FAILED')
      expect(output).not.toContain('gateway')
      expect(output).not.toContain(TOKEN)
    }
  )
})

describe('hostile or broken responses', () => {
  test("a server error can't echo the token, and is cut short", async () => {
    const list = byName(await load(), 'list_unified_records')
    const output = await list.run({ unified_model: 'crm', resource: 'echoerr' })
    expect(JSON.parse(output).error).toBe('TOOL_FAILED')
    expect(output).not.toContain(TOKEN)
    expect(output).toContain('[token]')
    expect(output.length).toBeLessThan(1_200)
  })

  test('a body over 5 MB is not read', async () => {
    const list = byName(await load(), 'list_unified_records')
    const output = JSON.parse(
      await list.run({ unified_model: 'crm', resource: 'huge' })
    )
    expect(output.error).toBe('TOOL_FAILED')
    expect(output.message).toContain('larger than')
  })

  test('an event stream that stays open is read up to the answer', async () => {
    const list = byName(await load(), 'list_unified_records')
    const output = await list.run({
      unified_model: 'crm',
      resource: 'openstream',
    })
    expect(JSON.parse(output)).toEqual({ result: [] })
  })

  test('a request whose body never ends times out', async () => {
    // Answers at once, then never finishes the body. Like a real fetch, the
    // body fails only when the request's signal aborts.
    const stalled = async (_url: string, init: RequestInit) =>
      new Response(
        new ReadableStream({
          start(controller) {
            init.signal?.addEventListener('abort', () =>
              controller.error(init.signal?.reason)
            )
          },
        }),
        { headers: { 'content-type': 'application/json' } }
      )
    const client = createPlatformMcpClient({
      token: TOKEN,
      baseUrl: BASE_URL,
      clientName: CLIENT.name,
      clientVersion: CLIENT.version,
      fetch: stalled as unknown as typeof fetch,
      timeoutMs: 50,
    })
    // Without a timeout the call would wait forever; fail after a second.
    let guard: ReturnType<typeof setTimeout> | undefined
    const outcome = await Promise.race([
      client.listTools().then(
        () => 'answered',
        (error: Error) => error.message
      ),
      new Promise(resolve => {
        guard = setTimeout(() => resolve('still waiting'), 1_000)
      }),
    ])
    clearTimeout(guard)
    expect(outcome).toBe('Platform MCP tools/list timed out after 0.05 seconds')
  })

  test('a token with a line break fails at setup without printing it', async () => {
    const error = await load({
      truto: { token: 'secret\nvalue', baseUrl: BASE_URL },
    }).catch(e => e)
    expect(error.message).toContain('line break')
    expect(error.message).not.toContain('secret')
    expect(server.seen).toHaveLength(0)
  })

  test('arguments that are not an object are refused', async () => {
    const list = byName(await load(), 'list_unified_records')
    for (const input of [null, undefined, 'x', []]) {
      const output = JSON.parse(await list.run(input as any))
      expect(output.error).toBe('INVALID_ARGUMENTS')
    }
  })
})

describe('requests', () => {
  test('carry the MCP 2026-07-28 headers and client name', async () => {
    await listContacts()
    const call = server.seen[1]
    expect(call.url).toBe(`${BASE_URL}/platform/mcp`)
    expect(call.headers['mcp-protocol-version']).toBe('2026-07-28')
    expect(call.headers['mcp-method']).toBe('tools/call')
    expect(call.headers['mcp-name']).toBe('list_unified_records')
    expect(call.headers['user-agent']).toBe('test-client/1.2.3')
    expect(
      call.body.params._meta['io.modelcontextprotocol/clientInfo']
    ).toEqual({ name: 'test-client', version: '1.2.3' })
    expect(call.init.redirect).toBe('error')
  })

  test('go to api.truto.one by default', async () => {
    server.setMode('loop')
    await load({ truto: { token: TOKEN } }).catch(() => {})
    expect(server.seen[0].url).toBe('https://api.truto.one/platform/mcp')
  })

  test('trailing slashes on the base URL are trimmed', async () => {
    await load({ truto: { token: TOKEN, baseUrl: `${BASE_URL}///` } })
    expect(server.seen[0].url).toBe(`${BASE_URL}/platform/mcp`)
  })

  test('a rejected token fails at setup without echoing it', async () => {
    const error = await load({
      truto: { token: 'wrong-token', baseUrl: BASE_URL },
    }).catch(e => e)
    expect(error.message).toContain('HTTP 401')
    expect(error.message).not.toContain('wrong-token')
  })
})
