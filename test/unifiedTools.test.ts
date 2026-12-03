// Run with `bun test`. Truto's Platform MCP server is replaced by a fake
// `fetch` (./fakePlatformMcp.ts), so no network is used.
import { convertToOpenAITool } from '@langchain/core/utils/function_calling'
import { createPlatformMcpClient } from '../src/core/platformMcp'
import { getUnifiedToolDefinitions } from '../src/core/unifiedTools'
import { getUnifiedTools, UNIFIED_TOOL_NAMES } from '../src/index'
import { createFakePlatformMcp, TOKEN } from './fakePlatformMcp'

const server = createFakePlatformMcp()
const realFetch = globalThis.fetch
const BASE_URL = 'https://api.truto.test'
const config = { truto: { token: TOKEN, baseUrl: BASE_URL } }
const ALL_TOOLS = { ...config, tools: [...UNIFIED_TOOL_NAMES] }
const ACCOUNT = 'account-1'
const OTHER_ACCOUNT = '11111111-1111-4111-8111-111111111111'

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

const parameters = (tool: any) =>
  (convertToOpenAITool(tool) as any).function.parameters
const parse = (output: unknown) => JSON.parse(String(output))
const listContacts = (tool: any, extra: Record<string, unknown> = {}) =>
  tool.invoke({ unified_model: 'crm', resource: 'contacts', ...extra })

describe('which tools', () => {
  test('only the read tools by default', async () => {
    const tools = await getUnifiedTools(ACCOUNT, config)
    expect(Object.keys(tools).sort()).toEqual([
      'get_unified_record',
      'list_unified_records',
    ])
  })

  test('the write tools when asked for by name', async () => {
    const tools = await getUnifiedTools(ACCOUNT, ALL_TOOLS)
    expect(Object.keys(tools).sort()).toEqual([...UNIFIED_TOOL_NAMES].sort())
  })

  test('an empty list gives no tools', async () => {
    const tools = await getUnifiedTools(ACCOUNT, { ...config, tools: [] })
    expect(Object.keys(tools)).toEqual([])
  })

  test('refuses a tool that is not a unified tool', async () => {
    await expect(
      getUnifiedTools(ACCOUNT, {
        ...config,
        tools: ['run_proxy_method' as any],
      })
    ).rejects.toThrow('Unknown unified tool: run_proxy_method')
  })

  test('reads a tool list sent over several pages', async () => {
    server.setMode('paged')
    const tools = await getUnifiedTools(ACCOUNT, ALL_TOOLS)
    expect(Object.keys(tools)).toHaveLength(6)
    expect(server.seen.map(r => r.body.params.cursor)).toEqual([
      undefined,
      'page-2',
    ])
  })

  test('stops when the server repeats a cursor', async () => {
    server.setMode('loop')
    await expect(getUnifiedTools(ACCOUNT, config)).rejects.toThrow(
      'did not finish'
    )
  })
})

describe('the pinned account', () => {
  test('is hidden from the model and sent on every call', async () => {
    const tools = await getUnifiedTools(ACCOUNT, config)
    const schema = parameters(tools.list_unified_records)
    expect(schema.properties).not.toHaveProperty('integrated_account_id')
    expect(schema.required).not.toContain('integrated_account_id')
    expect(schema.properties).toHaveProperty('unified_model')

    const output = parse(await listContacts(tools.list_unified_records))
    expect(output.result[0].account).toBe(ACCOUNT)
  })

  test('cannot be replaced by an argument the model sends', async () => {
    const tools = await getUnifiedTools(ACCOUNT, config)
    await expect(
      listContacts(tools.list_unified_records, {
        integrated_account_id: OTHER_ACCOUNT,
      })
    ).rejects.toThrow()
    expect(server.seen).toHaveLength(1) // only tools/list
  })

  // The core (shared by every framework package) must hold the pin on its
  // own, without LangChain's schema check in front of it.
  test('the core overrides an account argument', async () => {
    const client = createPlatformMcpClient({
      baseUrl: BASE_URL,
      token: TOKEN,
      clientName: 'test',
      clientVersion: '0',
    })
    const [list] = await getUnifiedToolDefinitions(client, {
      integratedAccountId: ACCOUNT,
      tools: ['list_unified_records'],
    })
    const output = parse(
      await list.run({
        unified_model: 'crm',
        resource: 'contacts',
        integrated_account_id: OTHER_ACCOUNT,
      })
    )
    expect(output.result[0].account).toBe(ACCOUNT)
  })

  test('cannot be replaced through __proto__', async () => {
    const tools = await getUnifiedTools(ACCOUNT, config)
    const input = JSON.parse(
      `{"unified_model":"crm","resource":"contacts","__proto__":{"integrated_account_id":"${OTHER_ACCOUNT}"}}`
    )
    const output = await tools.list_unified_records
      .invoke(input)
      .catch(() => '')
    expect(String(output)).not.toContain(OTHER_ACCOUNT)
  })

  // The account comes only from the caller, so a query naming it in any
  // form is refused before any request is made.
  test.each([
    { 'integrated_account_id[0]': OTHER_ACCOUNT },
    { '[integrated_account_id]': OTHER_ACCOUNT },
    { 'integrated_account_id[]': OTHER_ACCOUNT },
    { integrated_account_id: OTHER_ACCOUNT },
    { integrated_account_id: { 0: OTHER_ACCOUNT } },
  ])('refuses a query that names the account: %p', async query => {
    const tools = await getUnifiedTools(ACCOUNT, config)
    const output = parse(
      await listContacts(tools.list_unified_records, { query })
    )
    expect(output.error).toBe('INVALID_ARGUMENTS')
    expect(server.seen).toHaveLength(1)
  })

  test('refuses a query with more than 100 parameters', async () => {
    const tools = await getUnifiedTools(ACCOUNT, config)
    const padded: Record<string, string> = {}
    for (let i = 0; i < 1000; i++) padded[`k${i}`] = 'x'
    const output = parse(
      await listContacts(tools.list_unified_records, { query: padded })
    )
    expect(output.error).toBe('INVALID_ARGUMENTS')
    expect(server.seen).toHaveLength(1)
  })

  test('counts nested query keys', async () => {
    const tools = await getUnifiedTools(ACCOUNT, config)
    const filter: Record<string, string> = {}
    for (let i = 0; i < 101; i++) filter[`k${i}`] = 'x'
    const output = parse(
      await listContacts(tools.list_unified_records, { query: { filter } })
    )
    expect(output.error).toBe('INVALID_ARGUMENTS')
  })

  test('lets a normal query of 100 parameters through', async () => {
    const tools = await getUnifiedTools(ACCOUNT, config)
    const query: Record<string, unknown> = { filter: { name: 'a' } }
    for (let i = 0; i < 99; i++) query[`k${i}`] = 'x'
    const output = parse(
      await listContacts(tools.list_unified_records, { query })
    )
    expect(output.result).toHaveLength(1)
    expect(server.seen[1].body.params.arguments.query).toEqual(query)
  })
})

describe('a pinned unified model', () => {
  test('is hidden from the model, described, and sent', async () => {
    const tools = await getUnifiedTools(ACCOUNT, {
      ...config,
      unifiedModel: 'ticketing',
    })
    const tool = convertToOpenAITool(tools.list_unified_records) as any
    expect(tool.function.parameters.properties).not.toHaveProperty(
      'unified_model'
    )
    expect(tool.function.description).toMatch(
      /The unified model is ticketing\.$/
    )
    const output = parse(
      await tools.list_unified_records.invoke({ resource: 'tickets' })
    )
    expect(output.result[0].model).toBe('ticketing')
  })
})

describe('results', () => {
  test('a LangChain tool call gives a ToolMessage', async () => {
    const tools = await getUnifiedTools(ACCOUNT, config)
    const message: any = await tools.get_unified_record.invoke({
      id: 'call_1',
      name: 'get_unified_record',
      type: 'tool_call',
      args: { unified_model: 'crm', resource: 'contacts', id: '9' },
    } as any)
    expect(message.constructor.name).toBe('ToolMessage')
    expect(message.tool_call_id).toBe('call_1')
    expect(parse(message.content).result).toHaveLength(1)
  })

  test("the app's error comes back as text", async () => {
    const tools = await getUnifiedTools(ACCOUNT, config)
    const output = parse(
      await tools.list_unified_records.invoke({
        unified_model: 'crm',
        resource: 'apierr',
      })
    )
    expect(output.error).toBe('API_ERROR')
  })

  test('a result over 100,000 characters is refused', async () => {
    const tools = await getUnifiedTools(ACCOUNT, config)
    const output = parse(
      await tools.list_unified_records.invoke({
        unified_model: 'crm',
        resource: 'big',
      })
    )
    expect(output.error).toBe('RESULT_TOO_LARGE')
  })

  test.each(['sse', 'sse-multi'] as const)(
    'reads a server-sent event response (%s)',
    async mode => {
      const tools = await getUnifiedTools(ACCOUNT, config)
      server.setMode(mode)
      const output = parse(await listContacts(tools.list_unified_records))
      expect(output.result).toHaveLength(1)
    }
  )

  test.each(['html500', 'nullresult'] as const)(
    'a failed request comes back as text without the body (%s)',
    async mode => {
      const tools = await getUnifiedTools(ACCOUNT, config)
      server.setMode(mode)
      const output = String(await listContacts(tools.list_unified_records))
      expect(parse(output).error).toBe('TOOL_FAILED')
      expect(output).not.toContain('gateway')
      expect(output).not.toContain(TOKEN)
    }
  )
})

describe('requests', () => {
  test('carry the MCP 2026-07-28 headers and client name', async () => {
    const tools = await getUnifiedTools(ACCOUNT, config)
    await listContacts(tools.list_unified_records)
    const call = server.seen[1]
    expect(call.url).toBe(`${BASE_URL}/platform/mcp`)
    expect(call.headers['mcp-protocol-version']).toBe('2026-07-28')
    expect(call.headers['mcp-method']).toBe('tools/call')
    expect(call.headers['mcp-name']).toBe('list_unified_records')
    expect(call.headers['user-agent']).toMatch(/^langchain-toolset\/\d/)
    expect(
      call.body.params._meta['io.modelcontextprotocol/clientInfo'].name
    ).toBe('langchain-toolset')
    expect(call.init.redirect).toBe('error')
  })

  test('go to api.truto.one by default', async () => {
    server.setMode('loop')
    await getUnifiedTools(ACCOUNT, { truto: { token: TOKEN } }).catch(() => {})
    expect(server.seen[0].url).toBe('https://api.truto.one/platform/mcp')
  })

  test('a rejected token fails at setup without echoing it', async () => {
    const error = await getUnifiedTools(ACCOUNT, {
      truto: { token: 'wrong-token', baseUrl: BASE_URL },
    }).catch(e => e)
    expect(error.message).toContain('HTTP 401')
    expect(error.message).not.toContain('wrong-token')
  })
})
