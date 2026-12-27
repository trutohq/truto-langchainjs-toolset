import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { getTools } from '../src'

const BASE_URL = 'http://127.0.0.1:9'
const ACCOUNT_ID = 'test-account'
const WARNING =
  'This write may have gone through, so the record may already exist. Check before you send it again.'

const toolFor = (name: string, method: string) => ({
  name,
  description: name,
  resource: 'contacts',
  method,
  query_schema: { type: 'object', properties: { id: { type: 'string' } } },
  body_schema: { type: 'object', properties: { name: { type: 'string' } } },
  required: [],
})

const toolList = {
  result: [
    toolFor('list_contacts', 'list'),
    toolFor('create_a_contact', 'create'),
    toolFor('update_a_contact', 'update'),
    toolFor('delete_a_contact', 'delete'),
    toolFor('merge_contacts', 'merge'),
  ],
  next_cursor: null,
}

const json = (
  status: number,
  body: unknown,
  headers: Record<string, string> = {}
) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })

const badGateway = () => json(502, { message: 'Bad gateway' })
// What fetch throws when the connection breaks.
const brokenConnection = () => {
  throw new TypeError('fetch failed')
}
const rateLimited = () =>
  json(429, { message: 'Too many requests' }, { 'retry-after': '0' })

const realFetch = globalThis.fetch
let answers: Array<() => Response>
let toolCalls: string[]
let toolListAnswers: Array<() => Response>
let toolListCalls: number

beforeEach(() => {
  answers = []
  toolCalls = []
  toolListAnswers = []
  toolListCalls = 0
  globalThis.fetch = (async (
    input: string | URL | Request,
    init?: RequestInit
  ) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.pathname === `/integrated-account/${ACCOUNT_ID}/tools`) {
      toolListCalls++
      const answer = toolListAnswers.shift()
      return answer ? answer() : json(200, toolList)
    }
    toolCalls.push(`${init?.method ?? 'GET'} ${url.pathname}`)
    // The last answer stays, so a repeat gets it too and is counted.
    const answer = answers.length > 1 ? answers.shift() : answers[0]
    if (!answer) throw new Error(`no answer set for ${url.pathname}`)
    return answer()
  }) as typeof fetch
})

afterEach(() => {
  globalThis.fetch = realFetch
})

const load = (truto: { noRetry?: boolean } = {}) =>
  getTools(ACCOUNT_ID, {
    truto: { baseUrl: BASE_URL, token: 'test-token', ...truto },
  })

const writes = [
  ['create_a_contact', { name: 'Ada' }, 'POST /proxy/contacts'],
  ['update_a_contact', { id: 'c1', name: 'Ada' }, 'PATCH /proxy/contacts/c1'],
  ['delete_a_contact', { id: 'c1' }, 'DELETE /proxy/contacts/c1'],
  ['merge_contacts', { name: 'Ada' }, 'POST /proxy/contacts/merge'],
] as const

const unclearAnswers = [
  ['a 502', badGateway],
  ['a broken connection', brokenConnection],
] as const

describe('a write with an unclear answer', () => {
  for (const [what, answer] of unclearAnswers) {
    for (const [name, input, request] of writes) {
      test(`${name} is sent once after ${what}, and the model reads the warning`, async () => {
        answers = [answer]
        const tools = await load()

        const output = await tools[name].invoke(input)

        // Both in one check, so a failure shows the count and the text.
        expect({
          toolCalls,
          message: JSON.parse(output).truto_write_message,
          result: JSON.parse(output).truto_write_result,
        }).toEqual({
          toolCalls: [request],
          message: WARNING,
          result: 'unclear',
        })
      })
    }
  }
})

describe('calls that are repeated', () => {
  test('a list is sent again after a 502', async () => {
    answers = [
      badGateway,
      () => json(200, { result: [{ id: 'c1' }], next_cursor: null }),
    ]
    const tools = await load()

    const output = await tools.list_contacts.invoke({})

    expect(toolCalls).toEqual(['GET /proxy/contacts', 'GET /proxy/contacts'])
    expect(JSON.parse(output).items).toEqual([{ id: 'c1' }])
  })

  test('a create is sent again after a 429', async () => {
    answers = [rateLimited, () => json(200, { id: 'c1' })]
    const tools = await load()

    const output = await tools.create_a_contact.invoke({ name: 'Ada' })

    expect(toolCalls).toEqual(['POST /proxy/contacts', 'POST /proxy/contacts'])
    expect(JSON.parse(output)).toEqual({ id: 'c1' })
  })
})

describe('noRetry: true', () => {
  test('sends a create once after a 429', async () => {
    answers = [rateLimited, () => json(200, { id: 'c1' })]
    const tools = await load({ noRetry: true })

    const output = await tools.create_a_contact.invoke({ name: 'Ada' })

    expect(toolCalls).toEqual(['POST /proxy/contacts'])
    expect(JSON.parse(output).statusCode).toBe(429)
  })

  test('sends a list once after a 502', async () => {
    answers = [badGateway]
    const tools = await load({ noRetry: true })

    const output = await tools.list_contacts.invoke({})

    expect(toolCalls).toEqual(['GET /proxy/contacts'])
    expect(JSON.parse(output).statusCode).toBe(502)
  })

  test('loads the tools with one request', async () => {
    toolListAnswers = [rateLimited]

    await expect(load({ noRetry: true })).rejects.toThrow()

    expect(toolListCalls).toBe(1)
  })
})
