import { afterEach, beforeEach, expect, test } from 'bun:test'
import { AIMessage, HumanMessage, createAgent, fakeModel } from 'langchain'
import { getTools } from '../src'

const BASE_URL = 'http://127.0.0.1:9'
const ACCOUNT_ID = 'test-account'

const toolList = {
  result: [
    {
      name: 'list_all_users',
      description: 'List the users of the account',
      resource: 'users',
      method: 'list',
      query_schema: {
        type: 'object',
        properties: { limit: { type: 'number' } },
      },
      body_schema: {},
      required: [],
    },
  ],
  next_cursor: null,
}

const users = {
  result: [{ id: 'u1', name: 'Ada' }],
  next_cursor: null,
}

const realFetch = globalThis.fetch
let requests: URL[] = []

beforeEach(() => {
  requests = []
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    requests.push(url)
    const body =
      url.pathname === `/integrated-account/${ACCOUNT_ID}/tools`
        ? toolList
        : url.pathname === '/proxy/users'
        ? users
        : { error: 'unexpected request' }
    return new Response(JSON.stringify(body), {
      status: body === toolList || body === users ? 200 : 404,
      headers: { 'content-type': 'application/json' },
    })
  }) as typeof fetch
})

afterEach(() => {
  globalThis.fetch = realFetch
})

test('a createAgent agent gets the plain tool output', async () => {
  const tools = await getTools(ACCOUNT_ID, {
    truto: { baseUrl: BASE_URL, token: 'test-token' },
  })
  expect(Object.keys(tools)).toEqual(['list_all_users'])

  const model = fakeModel()
    .respondWithTools([
      { name: 'list_all_users', args: { limit: 5 }, id: 'call-1' },
    ])
    .respond(new AIMessage('Ada is the only user.'))

  const agent = createAgent({ model, tools: Object.values(tools) })
  const { messages } = await agent.invoke({
    messages: [new HumanMessage('Who are the users?')],
  })

  const proxyCall = requests.find(url => url.pathname === '/proxy/users')
  expect(proxyCall?.searchParams.get('integrated_account_id')).toBe(ACCOUNT_ID)
  expect(proxyCall?.searchParams.get('limit')).toBe('5')

  const toolMessages = messages.filter(message => message.type === 'tool')
  expect(toolMessages).toHaveLength(1)
  const content = toolMessages[0].content
  // With two copies of @langchain/core the agent wraps the tool's whole
  // ToolMessage into the content; here it must be the tool's own JSON.
  expect(typeof content).toBe('string')
  expect(JSON.parse(content as string)).toEqual({
    items: [{ id: 'u1', name: 'Ada' }],
    nextCursor: '',
  })

  expect(messages.at(-1)?.content).toBe('Ada is the only user.')
})
