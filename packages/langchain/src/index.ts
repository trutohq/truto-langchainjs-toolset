import { DynamicStructuredTool, tool } from '@langchain/core/tools'
import TrutoApi from '@truto/truto-ts-sdk'
import { each, keys, pick } from 'lodash-es'
import { version } from '../package.json'

// Sent after the SDK's own name, so Truto's logs tell this toolset's calls
// apart from plain SDK calls.
const USER_AGENT_SUFFIX = `langchain-toolset/${version}`

export const getPropertiesBySchema = (
  body: Record<string, any>,
  schema: Record<string, any>
) => {
  const keysToPick = keys(schema?.properties || {})
  return pick(body, keysToPick)
}

export async function getTools(
  integratedAccountId: string,
  config: {
    tags?: string[]
    methods?: string[]
    truto: {
      baseUrl?: string
      token: string
      /** Send every call once: the tools' reads and writes, and the loading of the tools. */
      noRetry?: boolean
    }
  }
): Promise<Record<string, DynamicStructuredTool<Record<string, any>>>> {
  const tools: Record<string, DynamicStructuredTool<Record<string, any>>> = {}

  const trutoApi = new TrutoApi({
    baseUrl: config.truto.baseUrl,
    token: config.truto.token,
    userAgentSuffix: USER_AGENT_SUFFIX,
    noRetry: config.truto.noRetry,
  })

  const availableTools = await trutoApi.integratedAccount.tools(
    integratedAccountId,
    config?.methods,
    config?.tags
  )

  each(availableTools, availableTool => {
    const toolName = availableTool.name
    tools[toolName] = tool(
      async (input: unknown) => {
        const config = input as Record<string, any>
        try {
          const resourceName = availableTool.resource
          const methodToCall = availableTool.method
          const query =
            getPropertiesBySchema(config, availableTool.query_schema) || {}
          const body =
            getPropertiesBySchema(config, availableTool.body_schema) || {}
          switch (methodToCall) {
            case 'list':
              return JSON.stringify(
                await trutoApi.proxyApi
                  .list({
                    integrated_account_id: integratedAccountId,
                    resource: resourceName,
                    ...query,
                  })
                  .next(),
                null,
                2
              )
            case 'get':
              return JSON.stringify(
                await trutoApi.proxyApi.get(config?.id, {
                  integrated_account_id: integratedAccountId,
                  resource: resourceName,
                  ...query,
                }),
                null,
                2
              )
            case 'create':
              return JSON.stringify(
                await trutoApi.proxyApi.create(body, {
                  integrated_account_id: integratedAccountId,
                  resource: resourceName,
                  ...query,
                }),
                null,
                2
              )
            case 'update':
              return JSON.stringify(
                await trutoApi.proxyApi.update(config?.id, body, {
                  integrated_account_id: integratedAccountId,
                  resource: resourceName,
                  ...query,
                }),
                null,
                2
              )
            case 'delete':
              return JSON.stringify(
                await trutoApi.proxyApi.delete(config?.id, {
                  integrated_account_id: integratedAccountId,
                  resource: resourceName,
                  ...query,
                }),
                null,
                2
              )
            default:
              return JSON.stringify(
                await trutoApi.proxyApi.customMethod(methodToCall, body, {
                  integrated_account_id: integratedAccountId,
                  resource: resourceName,
                  ...query,
                }),
                null,
                2
              )
          }
        } catch (error) {
          try {
            return JSON.stringify(error, null, 2)
          } catch (stringifyError) {
            try {
              return String(error)
            } catch (finalError) {
              return 'Unknown error occurred'
            }
          }
        }
      },
      {
        name: toolName,
        description: availableTool.description || '',
        schema: {
          type: 'object',
          properties: {
            ...(availableTool.query_schema?.properties || {}),
            ...(availableTool.body_schema?.properties || {}),
          },
          required: availableTool.required || [],
        },
      }
    )
  })

  return tools
}

export {
  getUnifiedTools,
  UNIFIED_TOOL_NAMES,
  type UnifiedToolName,
  type UnifiedToolsConfig,
} from './unified'

// A binding of its own: when the default export is getTools itself, the
// bundled type declarations lose the named getTools export.
const getToolsDefault: typeof getTools = getTools
export default getToolsDefault
