import { expect, test } from 'bun:test'
// OpenAI Agents SDK wiring on top of the core (packages/core/test covers the
// rest). `invoke` is how the SDK runs a tool: it gets the model's arguments
// as a JSON string.
import { RunContext } from '@openai/agents'
import {
  ACCOUNT,
  BASE_URL,
  OTHER_ACCOUNT,
  TOKEN,
  useFakePlatformMcp,
} from '../../core/test/fakePlatformMcp'
import { getUnifiedTools, UNIFIED_TOOL_NAMES } from '../src/index'

const server = useFakePlatformMcp()
const config = { truto: { token: TOKEN, baseUrl: BASE_URL } }
const contacts = { unified_model: 'crm', resource: 'contacts' }
const run = (tool: any, input: unknown) =>
  tool.invoke(new RunContext(), JSON.stringify(input))
const byName = (tools: any[], name: string) => tools.find(t => t.name === name)

test('gives the read tools by default, the rest by name', async () => {
  const read = await getUnifiedTools(ACCOUNT, config)
  expect(read.map(t => t.name).sort()).toEqual([
    'get_unified_record',
    'list_unified_records',
  ])
  const all = await getUnifiedTools(ACCOUNT, {
    ...config,
    tools: [...UNIFIED_TOOL_NAMES],
  })
  expect(all).toHaveLength(6)
})

test('the model sees a non-strict schema without the account', async () => {
  const list = byName(
    await getUnifiedTools(ACCOUNT, config),
    'list_unified_records'
  )
  expect(list.type).toBe('function')
  expect(list.strict).toBe(false)
  expect(list.parameters.properties).not.toHaveProperty('integrated_account_id')
  expect(list.parameters.properties).toHaveProperty('resource')
})

test('calls the pinned account', async () => {
  const list = byName(
    await getUnifiedTools(ACCOUNT, config),
    'list_unified_records'
  )
  const output = await run(list, contacts)
  expect(JSON.parse(output).result[0].account).toBe(ACCOUNT)
})

test('an account the model sends never reaches Truto', async () => {
  const list = byName(
    await getUnifiedTools(ACCOUNT, config),
    'list_unified_records'
  )
  const output = await run(list, {
    ...contacts,
    integrated_account_id: OTHER_ACCOUNT,
  })
  const calls = server.seen.filter(r => r.body.method === 'tools/call')
  expect(calls).toHaveLength(1)
  expect(calls[0].body.params.arguments.integrated_account_id).toBe(ACCOUNT)
  expect(JSON.parse(output).result[0].account).toBe(ACCOUNT)
})

test('a failed request comes back as text', async () => {
  const list = byName(
    await getUnifiedTools(ACCOUNT, config),
    'list_unified_records'
  )
  server.setMode('html500')
  const output = await run(list, contacts)
  expect(JSON.parse(output).error).toBe('TOOL_FAILED')
})

test('names itself truto-openai-agents', async () => {
  const list = byName(
    await getUnifiedTools(ACCOUNT, config),
    'list_unified_records'
  )
  await run(list, contacts)
  expect(server.seen[1].headers['user-agent']).toMatch(
    /^truto-openai-agents\/\d+\.\d+\.\d+$/
  )
})
