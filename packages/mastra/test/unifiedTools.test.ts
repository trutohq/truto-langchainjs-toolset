import { expect, test } from 'bun:test'
// Mastra wiring on top of the core (packages/core/test covers the rest).
// `execute` is the tool's public entry point: Mastra checks the input
// against the schema there before running it.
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
const run = (tool: any, input: unknown) => tool.execute(input, {})

test('gives the read tools by default, the rest by name', async () => {
  const read = await getUnifiedTools(ACCOUNT, config)
  expect(Object.keys(read).sort()).toEqual([
    'get_unified_record',
    'list_unified_records',
  ])
  expect(read.list_unified_records.id).toBe('list_unified_records')
  const all = await getUnifiedTools(ACCOUNT, {
    ...config,
    tools: [...UNIFIED_TOOL_NAMES],
  })
  expect(Object.keys(all)).toHaveLength(6)
})

test('the schema the model gets leaves out the account', async () => {
  const tools = await getUnifiedTools(ACCOUNT, config)
  // Mastra wraps the schema as a Standard Schema and gives the model its
  // JSON Schema form.
  const wrapped: any = tools.list_unified_records.inputSchema
  const schema = wrapped['~standard'].jsonSchema.input({ target: 'draft-07' })
  expect(schema.properties).not.toHaveProperty('integrated_account_id')
  expect(schema.properties).toHaveProperty('resource')
})

test('calls the pinned account', async () => {
  const tools = await getUnifiedTools(ACCOUNT, config)
  const output = await run(tools.list_unified_records, contacts)
  expect(JSON.parse(output).result[0].account).toBe(ACCOUNT)
})

test('an account the model sends never reaches Truto', async () => {
  const tools = await getUnifiedTools(ACCOUNT, config)
  // The schema allows no other fields, so Mastra refuses the input before
  // the tool runs. The core tests cover the pin itself.
  const output = await run(tools.list_unified_records, {
    ...contacts,
    integrated_account_id: OTHER_ACCOUNT,
  })
  expect(output.error).toBe(true)
  expect(output.message).toContain('additional')
  expect(server.seen.map(r => r.body.method)).toEqual(['tools/list'])
})

test('a failed request comes back as text', async () => {
  const tools = await getUnifiedTools(ACCOUNT, config)
  server.setMode('html500')
  const output = await run(tools.list_unified_records, contacts)
  expect(JSON.parse(output).error).toBe('TOOL_FAILED')
})

test('names itself truto-mastra', async () => {
  const tools = await getUnifiedTools(ACCOUNT, config)
  await run(tools.list_unified_records, contacts)
  expect(server.seen[1].headers['user-agent']).toMatch(
    /^truto-mastra\/\d+\.\d+\.\d+$/
  )
})
