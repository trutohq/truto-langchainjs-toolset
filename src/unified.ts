import { DynamicStructuredTool, tool } from '@langchain/core/tools'
import { version } from '../package.json'
import { createPlatformMcpClient } from './core/platformMcp'
import {
  getUnifiedToolDefinitions,
  type UnifiedToolName,
} from './core/unifiedTools'

export { UNIFIED_TOOL_NAMES, type UnifiedToolName } from './core/unifiedTools'

/**
 * Tools for Truto's unified APIs on one connected account: list, get, create,
 * update and delete records, and run custom methods, in Truto's unified shape.
 * The same tools work for every app in a category (for example every CRM).
 * Only the read tools are given unless `tools` names the others.
 *
 * They call Truto's Platform MCP server, so the API token needs the
 * `platform:operate` scope (API tokens have it).
 */
export async function getUnifiedTools(
  integratedAccountId: string,
  config: {
    // Pin the unified model (for example 'crm'), so the model only picks the
    // resource.
    unifiedModel?: string
    // Only these tools. Read-only (list_unified_records and
    // get_unified_record) when left out.
    tools?: UnifiedToolName[]
    truto: {
      baseUrl?: string
      token: string
    }
  }
): Promise<Record<string, DynamicStructuredTool<Record<string, any>>>> {
  const client = createPlatformMcpClient({
    baseUrl: config.truto.baseUrl,
    token: config.truto.token,
    clientName: 'langchain-toolset',
    clientVersion: version,
  })
  const definitions = await getUnifiedToolDefinitions(client, {
    integratedAccountId,
    unifiedModel: config.unifiedModel,
    tools: config.tools,
  })

  const tools: Record<string, DynamicStructuredTool<Record<string, any>>> = {}
  for (const definition of definitions) {
    tools[definition.name] = tool(
      async (input: unknown) => {
        // Errors come back as text, as getTools does, so the agent loop
        // keeps going and the model can read what went wrong.
        try {
          return await definition.run((input ?? {}) as Record<string, unknown>)
        } catch (error) {
          return JSON.stringify({
            error: 'TOOL_FAILED',
            message: error instanceof Error ? error.message : String(error),
          })
        }
      },
      {
        name: definition.name,
        description: definition.description,
        schema: definition.inputSchema,
      }
    ) as DynamicStructuredTool<Record<string, any>>
  }
  return tools
}
