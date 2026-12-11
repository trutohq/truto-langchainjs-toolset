# @truto/mastra

Truto's unified APIs as tools for the [Mastra](https://mastra.ai). One set of tools works for every app in a category: the same `list_unified_records` call lists contacts from whichever CRM your customer connected.

## Installation

```bash
npm install @truto/mastra @mastra/core zod
```

## Usage

```typescript
import { Agent } from '@mastra/core/agent'
import { getUnifiedTools } from '@truto/mastra'

const tools = await getUnifiedTools(INTEGRATED_ACCOUNT_ID, {
  truto: { token: process.env.TRUTO_API_TOKEN as string },
  unifiedModel: 'crm', // optional: the model then only picks the resource, e.g. contacts
})

const agent = new Agent({
  id: 'crm-assistant',
  name: 'CRM assistant',
  instructions: 'You answer questions about the CRM.',
  model: 'openai/gpt-5',
  tools,
})

const result = await agent.generate('Who are my five newest contacts?')
```

To let the agent create and update records too, name the tools:

```typescript
const tools = await getUnifiedTools(INTEGRATED_ACCOUNT_ID, {
  truto: { token: process.env.TRUTO_API_TOKEN as string },
  tools: ['list_unified_records', 'get_unified_record', 'create_unified_record', 'update_unified_record'],
})
```

`getUnifiedTools` returns Mastra tools keyed by name, for an agent's `tools`. Works with `@mastra/core` 1.87 or later.

## Parameters

`getUnifiedTools(integratedAccountId, config)`

- `integratedAccountId` (string): the connected account every call goes to. The model can't change it.
- `config.truto.token` (string): a Truto API token. It needs the `platform:operate` scope, which API tokens have.
- `config.truto.baseUrl` (string, optional): defaults to `https://api.truto.one`.
- `config.unifiedModel` (string, optional): pins the unified model, such as `crm` or `ticketing`. Without it, the model passes the unified model on each call.
- `config.tools` (array, optional): the tools to give, from `UNIFIED_TOOL_NAMES`. Defaults to the read tools, `list_unified_records` and `get_unified_record`.

## Tools

| Tool | What it does |
| --- | --- |
| `list_unified_records` | Lists records of a resource, such as `crm` contacts |
| `get_unified_record` | Gets one record by ID |
| `create_unified_record` | Creates a record |
| `update_unified_record` | Updates a record |
| `delete_unified_record` | Deletes a record |
| `run_unified_method` | Runs a custom method of a resource, which can change data |

Records come back in Truto's unified shape, so the same tools work for every app in a category, for example every CRM. Only the read tools are given unless you name the others in `tools`; treat `run_unified_method` as a write tool.

Tools return their result as JSON text. Errors, such as a bad argument or the app's own API error, come back as text too, so the model can read them and try again.

The tools call Truto's [Platform MCP server](https://truto.one/docs/guides/assistant/platform-mcp-server).

## Requirements

- Node.js 22.13 or later
- A Truto API token and a connected account (integrated account) ID

## License

MIT
