import { dynamicTool, jsonSchema, type JSONSchema7, type ToolSet } from 'ai'
import { version } from '../package.json'
import { loadUnifiedTools, type UnifiedToolsConfig } from '../../core/src'

export {
  UNIFIED_TOOL_NAMES,
  type UnifiedToolName,
  type UnifiedToolsConfig,
} from '../../core/src'

/**
 * Vercel AI SDK tools for Truto's unified APIs on one connected account:
 * list, get, create, update and delete records, and run custom methods, in
 * Truto's unified shape. The same tools work for every app in a category
 * (for example every CRM). Only the read tools are given unless `tools`
 * names the others.
 *
 * Pass the result as `tools` to `generateText`, `streamText` or an Agent.
 * They call Truto's Platform MCP server, so the API token needs the
 * `platform:operate` scope (API tokens have it).
 */
export async function getUnifiedTools(
  integratedAccountId: string,
  config: UnifiedToolsConfig
): Promise<ToolSet> {
  const definitions = await loadUnifiedTools(integratedAccountId, config, {
    name: 'truto-ai-sdk',
    version,
  })

  const tools: ToolSet = {}
  for (const definition of definitions) {
    // A dynamic tool, because the schema comes from Truto at run time.
    tools[definition.name] = dynamicTool({
      description: definition.description,
      inputSchema: jsonSchema(definition.inputSchema as JSONSchema7),
      // Errors come back as text (`run` never throws), so the model can read
      // what went wrong.
      execute: input =>
        definition.run((input ?? {}) as Record<string, unknown>),
    })
  }
  return tools
}
