import { DynamicStructuredTool, tool } from '@langchain/core/tools'
import { version } from '../package.json'
import { loadUnifiedTools, type UnifiedToolsConfig } from '../../core/src'

export {
  UNIFIED_TOOL_NAMES,
  type UnifiedToolName,
  type UnifiedToolsConfig,
} from '../../core/src'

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
  config: UnifiedToolsConfig
): Promise<Record<string, DynamicStructuredTool<Record<string, any>>>> {
  const definitions = await loadUnifiedTools(integratedAccountId, config, {
    name: 'langchain-toolset',
    version,
  })

  const tools: Record<string, DynamicStructuredTool<Record<string, any>>> = {}
  for (const definition of definitions) {
    tools[definition.name] = tool(
      // Errors come back as text (`run` never throws), as getTools does, so
      // the agent loop keeps going and the model can read what went wrong.
      (input: unknown) =>
        definition.run((input ?? {}) as Record<string, unknown>),
      {
        name: definition.name,
        description: definition.description,
        schema: definition.inputSchema,
      }
    ) as DynamicStructuredTool<Record<string, any>>
  }
  return tools
}
