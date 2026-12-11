# @truto/openai-agents

Truto's unified APIs as tools for the [OpenAI Agents SDK](https://openai.github.io/openai-agents-js/). One set of tools works for every app in a category: the same `list_unified_records` call lists contacts from whichever CRM your customer connected.

## Installation

```bash
npm install @truto/openai-agents @openai/agents zod
```

## Usage

```typescript
import { Agent, run } from '@openai/agents'
import { getUnifiedTools } from '@truto/openai-agents'

const tools = await getUnifiedTools(INTEGRATED_ACCOUNT_ID, {
  truto: { token: process.env.TRUTO_API_TOKEN as string },
  unifiedModel: 'crm', // optional: the model then only picks the resource, e.g. contacts
})

const agent = new Agent({
  name: 'CRM assistant',
  instructions: 'You answer questions about the CRM.',
  tools,
})

const result = await run(agent, 'Who are my five newest contacts?')
console.log(result.finalOutput)
```

To let the agent create and update records too, name the tools:

```typescript
const tools = await getUnifiedTools(INTEGRATED_ACCOUNT_ID, {
  truto: { token: process.env.TRUTO_API_TOKEN as string },
  tools: ['list_unified_records', 'get_unified_record', 'create_unified_record', 'update_unified_record'],
})
```

`getUnifiedTools` returns an array of function tools for an agent's `tools`. They use non-strict schemas, because Truto's tools have optional fields. Tested with `@openai/agents` 0.23. The peer range also allows later 0.x releases.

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

- Node.js 22.12 or later
- A Truto API token and a connected account (integrated account) ID

## License

MIT
