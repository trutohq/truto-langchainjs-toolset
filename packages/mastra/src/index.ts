import { createTool } from '@mastra/core/tools'
import { version } from '../package.json'
import { loadUnifiedTools, type UnifiedToolsConfig } from '../../core/src'

type ToolInputSchema = Parameters<typeof createTool>[0]['inputSchema']

export {
  UNIFIED_TOOL_NAMES,
  type UnifiedToolName,
  type UnifiedToolsConfig,
} from '../../core/src'

/**
 * Mastra tools for Truto's unified APIs on one connected account: list, get,
 * create, update and delete records, and run custom methods, in Truto's
 * unified shape. The same tools work for every app in a category (for
 * example every CRM). Only the read tools are given unless `tools` names the
 * others.
 *
 * Pass the result as an Agent's `tools`. They call Truto's Platform MCP
 * server, so the API token needs the `platform:operate` scope (API tokens
 * have it).
 */
export async function getUnifiedTools(
  integratedAccountId: string,
  config: UnifiedToolsConfig
): Promise<Record<string, ReturnType<typeof createTool>>> {
  const definitions = await loadUnifiedTools(integratedAccountId, config, {
    name: 'truto-mastra',
    version,
  })

  const tools: Record<string, ReturnType<typeof createTool>> = {}
  for (const definition of definitions) {
    tools[definition.name] = createTool({
      id: definition.name,
      description: definition.description,
      // Mastra takes a JSON Schema as it is, and checks the input against it.
      inputSchema: definition.inputSchema as ToolInputSchema,
      // Errors come back as text (`run` never throws), so the model can read
      // what went wrong.
      execute: async (input: unknown) =>
        definition.run((input ?? {}) as Record<string, unknown>),
    })
  }
  return tools
}
