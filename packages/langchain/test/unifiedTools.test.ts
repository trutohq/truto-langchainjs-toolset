import { expect, test } from 'bun:test'
// LangChain wiring on top of the core (packages/core/test covers the rest).
import { convertToOpenAITool } from '@langchain/core/utils/function_calling'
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
const parse = (output: unknown) => JSON.parse(String(output))
const contacts = { unified_model: 'crm', resource: 'contacts' }

test('gives the read tools by default, the rest by name', async () => {
  const read = await getUnifiedTools(ACCOUNT, config)
  expect(Object.keys(read).sort()).toEqual([
    'get_unified_record',
    'list_unified_records',
  ])
  const all = await getUnifiedTools(ACCOUNT, {
    ...config,
    tools: [...UNIFIED_TOOL_NAMES],
  })
  expect(Object.keys(all)).toHaveLength(6)
})

test('the model sees a schema without the account', async () => {
  const tools = await getUnifiedTools(ACCOUNT, config)
  const tool = convertToOpenAITool(tools.list_unified_records) as any
  expect(tool.function.name).toBe('list_unified_records')
  expect(tool.function.parameters.properties).not.toHaveProperty(
    'integrated_account_id'
  )
  expect(tool.function.parameters.properties).toHaveProperty('resource')
})

test('calls the pinned account', async () => {
  const tools = await getUnifiedTools(ACCOUNT, config)
  const output = parse(await tools.list_unified_records.invoke(contacts))
  expect(output.result[0].account).toBe(ACCOUNT)
})

test('rejects an account the model sends, before any request', async () => {
  const tools = await getUnifiedTools(ACCOUNT, config)
  await expect(
    tools.list_unified_records.invoke({
      ...contacts,
      integrated_account_id: OTHER_ACCOUNT,
    })
  ).rejects.toThrow()
  expect(server.seen).toHaveLength(1) // only tools/list
})

test('a tool call gives a ToolMessage', async () => {
  const tools = await getUnifiedTools(ACCOUNT, config)
  const message: any = await tools.get_unified_record.invoke({
    id: 'call_1',
    name: 'get_unified_record',
    type: 'tool_call',
    args: { ...contacts, id: '9' },
  } as any)
  expect(message.constructor.name).toBe('ToolMessage')
  expect(message.tool_call_id).toBe('call_1')
  expect(parse(message.content).result).toHaveLength(1)
})

test('a failed request comes back as text', async () => {
  const tools = await getUnifiedTools(ACCOUNT, config)
  server.setMode('html500')
  const output = parse(await tools.list_unified_records.invoke(contacts))
  expect(output.error).toBe('TOOL_FAILED')
})

test('names itself langchain-toolset', async () => {
  const tools = await getUnifiedTools(ACCOUNT, config)
  await tools.list_unified_records.invoke(contacts)
  expect(server.seen[1].headers['user-agent']).toMatch(
    /^langchain-toolset\/\d+\.\d+\.\d+$/
  )
})
