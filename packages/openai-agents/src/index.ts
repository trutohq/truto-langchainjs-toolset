import { tool, type FunctionTool } from '@openai/agents'
import { version } from '../package.json'
import { loadUnifiedTools, type UnifiedToolsConfig } from '../../core/src'

export {
  UNIFIED_TOOL_NAMES,
  type UnifiedToolName,
  type UnifiedToolsConfig,
} from '../../core/src'

/**
 * OpenAI Agents SDK tools for Truto's unified APIs on one connected account:
 * list, get, create, update and delete records, and run custom methods, in
 * Truto's unified shape. The same tools work for every app in a category
 * (for example every CRM). Only the read tools are given unless `tools`
 * names the others.
 *
 * Pass the result as an Agent's `tools`. They call Truto's Platform MCP
 * server, so the API token needs the `platform:operate` scope (API tokens
 * have it).
 */
export async function getUnifiedTools(
  integratedAccountId: string,
  config: UnifiedToolsConfig
): Promise<FunctionTool[]> {
  const definitions = await loadUnifiedTools(integratedAccountId, config, {
    name: 'truto-openai-agents',
    version,
  })

  return definitions.map(
    definition =>
      tool({
        name: definition.name,
        description: definition.description,
        // Truto's schemas have optional fields, which strict mode can't express.
        parameters: definition.inputSchema as any,
        strict: false,
        // Errors come back as text (`run` never throws), so the model can read
        // what went wrong.
        execute: (input: unknown) =>
          definition.run((input ?? {}) as Record<string, unknown>),
      }) as FunctionTool
  )
}
