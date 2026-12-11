import { expect, test } from 'bun:test'
// Vercel AI SDK wiring on top of the core (packages/core/test covers the
// rest). Tool calls go through generateText with a mock model, so the SDK
// checks the input against the schema and runs the tool as it would live.
import { generateText } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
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

// A model that asks for one tool call and stops.
const modelCalling = (toolName: string, input: unknown) =>
  new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [
        {
          type: 'tool-call',
          toolCallId: 'call_1',
          toolName,
          input: JSON.stringify(input),
        },
      ],
      finishReason: { unified: 'tool-calls', raw: undefined },
      usage: {
        inputTokens: {
          total: 1,
          noCache: 1,
          cacheRead: undefined,
          cacheWrite: undefined,
        },
        outputTokens: { total: 1, text: 1, reasoning: undefined },
      },
      warnings: [],
    }),
  } as any)

const callTool = async (toolName: string, input: unknown, extra = {}) => {
  const tools = await getUnifiedTools(ACCOUNT, { ...config, ...extra })
  const result = await generateText({
    model: modelCalling(toolName, input),
    tools,
    prompt: 'Use the tool.',
  })
  return result.steps[0].content.find(
    part => part.type === 'tool-result' || part.type === 'tool-error'
  ) as any
}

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
  const model = modelCalling('list_unified_records', contacts)
  await generateText({ model, tools, prompt: 'Use the tool.' })
  const sent = model.doGenerateCalls[0].tools?.find(
    (t: any) => t.name === 'list_unified_records'
  ) as any
  expect(sent.inputSchema.properties).not.toHaveProperty(
    'integrated_account_id'
  )
  expect(sent.inputSchema.properties).toHaveProperty('resource')
})

test('calls the pinned account', async () => {
  const part = await callTool('list_unified_records', contacts)
  expect(part.type).toBe('tool-result')
  expect(JSON.parse(part.output).result[0].account).toBe(ACCOUNT)
})

test('an account the model sends never reaches Truto', async () => {
  const part = await callTool('list_unified_records', {
    ...contacts,
    integrated_account_id: OTHER_ACCOUNT,
  })
  const calls = server.seen.filter(r => r.body.method === 'tools/call')
  expect(calls).toHaveLength(1)
  expect(calls[0].body.params.arguments.integrated_account_id).toBe(ACCOUNT)
  expect(JSON.stringify(part)).not.toContain(`"account":"${OTHER_ACCOUNT}"`)
})

test('a failed request comes back as text', async () => {
  server.setMode('ok')
  const tools = await getUnifiedTools(ACCOUNT, config)
  server.setMode('html500')
  const result = await generateText({
    model: modelCalling('list_unified_records', contacts),
    tools,
    prompt: 'Use the tool.',
  })
  const part = result.steps[0].content.find(
    p => p.type === 'tool-result'
  ) as any
  expect(JSON.parse(part.output).error).toBe('TOOL_FAILED')
})

test('names itself truto-ai-sdk', async () => {
  await callTool('list_unified_records', contacts)
  expect(server.seen[1].headers['user-agent']).toMatch(
    /^truto-ai-sdk\/\d+\.\d+\.\d+$/
  )
})
