import {
  createPlatformMcpClient,
  type JsonSchema,
  type McpToolResult,
  type PlatformMcpClient,
} from './platformMcp'

// The Platform MCP tools that call Truto's unified APIs. Each takes the
// connected account, a unified model and a resource (for example crm +
// contacts), so one set of tools works across every app in a category.
export const UNIFIED_TOOL_NAMES = [
  'list_unified_records',
  'get_unified_record',
  'create_unified_record',
  'update_unified_record',
  'delete_unified_record',
  'run_unified_method',
] as const

export type UnifiedToolName = (typeof UNIFIED_TOOL_NAMES)[number]

// Without a `tools` option only the read tools are given, so an agent can't
// change data unless the caller asks for the write tools by name.
const DEFAULT_TOOLS: readonly UnifiedToolName[] = [
  'list_unified_records',
  'get_unified_record',
]

// The account is set by the caller, never by the query: a query that names
// it in any form is refused, and a query is capped at 100 parameters.
const MAX_QUERY_KEYS = 100
const ACCOUNT_KEY = /^\[?integrated_account_id(?:$|[[\]])/
// Results past this are refused rather than cut off, as Platform MCP does.
const MAX_RESULT_CHARS = 100_000

export type UnifiedToolsOptions = {
  integratedAccountId: string
  // Pin the unified model (for example 'crm'), so the model only picks the
  // resource.
  unifiedModel?: string
  // Only these tools. list_unified_records and get_unified_record when left
  // out.
  tools?: UnifiedToolName[]
}

// A framework-neutral tool: each package turns these into its own tool type.
export type UnifiedTool = {
  name: UnifiedToolName
  description: string
  inputSchema: JsonSchema
  // Returns the tool's result as text (JSON) and never throws: errors (a bad
  // argument, the app's API error, a failed request) come back as text too,
  // so the agent loop keeps going and the model can act on them.
  run(args: Record<string, unknown>): Promise<string>
}

// What every framework package takes as its config.
export type UnifiedToolsConfig = {
  // Pin the unified model (for example 'crm'), so the model only picks the
  // resource.
  unifiedModel?: string
  // Only these tools. list_unified_records and get_unified_record when left
  // out.
  tools?: UnifiedToolName[]
  truto: {
    baseUrl?: string
    token: string
  }
}

// Connects to Truto's Platform MCP server as `client` (the package's name
// and version, sent in the User-Agent so Truto can count each package's
// calls) and returns the unified tools for one connected account.
export async function loadUnifiedTools(
  integratedAccountId: string,
  config: UnifiedToolsConfig,
  client: { name: string; version: string }
): Promise<UnifiedTool[]> {
  return getUnifiedToolDefinitions(
    createPlatformMcpClient({
      baseUrl: config.truto.baseUrl,
      token: config.truto.token,
      clientName: client.name,
      clientVersion: client.version,
    }),
    {
      integratedAccountId,
      unifiedModel: config.unifiedModel,
      tools: config.tools,
    }
  )
}

export async function getUnifiedToolDefinitions(
  client: PlatformMcpClient,
  options: UnifiedToolsOptions
): Promise<UnifiedTool[]> {
  // Pinned arguments are removed from the schema the model sees and always
  // override what it sends, so a tool call cannot reach another account.
  const pinned: Record<string, string> = {
    integrated_account_id: options.integratedAccountId,
  }
  if (options.unifiedModel) pinned.unified_model = options.unifiedModel

  const wanted: readonly string[] = options.tools ?? DEFAULT_TOOLS
  for (const name of wanted) {
    if (!(UNIFIED_TOOL_NAMES as readonly string[]).includes(name)) {
      throw new Error(`Unknown unified tool: ${name}`)
    }
  }
  const available = (await client.listTools()).filter(tool =>
    wanted.includes(tool.name)
  )
  const missing = wanted.filter(
    name => !available.some(tool => tool.name === name)
  )
  if (missing.length > 0) {
    throw new Error(
      `Truto's Platform MCP server does not offer: ${missing.join(', ')}`
    )
  }

  return available.map(tool => ({
    name: tool.name as UnifiedToolName,
    description: options.unifiedModel
      ? `${tool.description ?? ''} The unified model is ${
          options.unifiedModel
        }.`.trim()
      : tool.description ?? '',
    inputSchema: withoutPinned(tool.inputSchema, Object.keys(pinned)),
    run: async args => {
      if (!args || typeof args !== 'object' || Array.isArray(args)) {
        return JSON.stringify({
          error: 'INVALID_ARGUMENTS',
          message: 'arguments must be an object',
        })
      }
      const invalid = checkQuery(args.query)
      if (invalid) {
        return JSON.stringify({ error: 'INVALID_ARGUMENTS', message: invalid })
      }
      try {
        return resultText(
          await client.callTool(tool.name, { ...args, ...pinned })
        )
      } catch (error) {
        return JSON.stringify({
          error: 'TOOL_FAILED',
          message: error instanceof Error ? error.message : String(error),
        })
      }
    },
  }))
}

function checkQuery(query: unknown): string | undefined {
  if (!query || typeof query !== 'object' || Array.isArray(query)) return
  // Keys as Truto sends them: a nested object becomes `key[inner]`.
  const keys: string[] = []
  for (const [key, value] of Object.entries(query)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      for (const inner of Object.keys(value)) keys.push(`${key}[${inner}]`)
    } else {
      keys.push(key)
    }
  }
  if (keys.some(key => ACCOUNT_KEY.test(key))) {
    return 'query must not set integrated_account_id: the account is fixed'
  }
  if (keys.length > MAX_QUERY_KEYS) {
    return `query can have at most ${MAX_QUERY_KEYS} parameters`
  }
}

function withoutPinned(schema: JsonSchema, pinned: string[]): JsonSchema {
  const properties = { ...(schema.properties ?? {}) }
  for (const key of pinned) delete properties[key]
  return {
    ...schema,
    properties,
    required: (schema.required ?? []).filter(
      (key: string) => !pinned.includes(key)
    ),
  }
}

function resultText(result: McpToolResult): string {
  const text = (result.content ?? [])
    .filter(part => part.type === 'text' && typeof part.text === 'string')
    .map(part => part.text)
    .join('\n')
  const out = text || JSON.stringify(result.structuredContent ?? null)
  if (out.length > MAX_RESULT_CHARS) {
    return JSON.stringify({
      error: 'RESULT_TOO_LARGE',
      message:
        'The result is too large. Ask for fewer rows with query.limit, or add truto_ignore_remote_data: true to query.',
    })
  }
  return out
}
