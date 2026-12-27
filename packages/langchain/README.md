# Truto Toolset for LangChain.js

LangChain.js tools for Truto. Use it when a LangChain.js agent must read or write your customers' connected apps (CRM, HRIS, ATS, ticketing, accounting and 1,500+ more): it turns the Proxy API methods configured as tools on Truto, and Truto's unified APIs (see [getUnifiedTools](#getunifiedtools)), into LangChain tools for one connected account. Read more about configuring tools on Truto [here](https://truto.one/docs/guides/tools/overview).

![tool_calling](https://github.com/user-attachments/assets/929974df-20b3-4fbc-917c-cf7c0254fc49)


## Installation

```bash
npm install @truto/langchain-toolset @langchain/core langchain
# or
yarn add @truto/langchain-toolset @langchain/core langchain
```

The toolset works with LangChain.js 1.x. It uses your app's own copy of `@langchain/core` (a peer dependency), so the tools and your agent share one copy. For LangChain.js 0.3, use version 0.1.x of the toolset.

## Prerequisites

- Node.js 22.12 or later, with any package manager (npm, Yarn, pnpm or Bun)
- LangChain.js 1.x (`langchain` and `@langchain/core`)
- A Truto API token
- To run the examples only: [Bun](https://bun.sh) and an OpenAI API key

## Environment Setup

Create a `.env` file in your project root with the following variables:

```env
TRUTO_API_TOKEN=your_truto_api_token

#OPTIONAL
OPENAI_API_KEY=your_openai_api_key # if you are using OpenAI models
TRUTO_API_BASE_URL=your_truto_api_base_url
```

## Usage

Here's a complete example that gives the Truto tools to a LangChain.js agent made with `createAgent`. The agent calls the tools it needs, as many times as it needs, and then answers.

To create or modify tools, please refer this [Truto guide](https://truto.one/docs/guides/tools/overview).

```typescript
import { ChatOpenAI } from '@langchain/openai';
import { createAgent } from 'langchain';
import { getTools } from '@truto/langchain-toolset';

const INTEGRATED_ACCOUNT_ID = 'your_account_id';

async function main() {
  // Get all available tools for a customer connection
  const tools = await getTools(INTEGRATED_ACCOUNT_ID, {
    truto: {
      baseUrl: process.env.TRUTO_API_BASE_URL,
      token: process.env.TRUTO_API_TOKEN as string,
    },
    // Optional: Filter tools by specific methods
    methods: ['list', 'get', 'create', 'update', 'delete', 'read', 'write', 'custom', 'your_custom_method_name']
  });

  const agent = createAgent({
    model: new ChatOpenAI({ model: 'o3-mini' }),
    tools: Object.values(tools),
    systemPrompt:
      'You are an assistant who uses the available tools to give the user an answer. Make sure you respect the arguments required for a tool call, use them to filter down the results wherever necessary. All the tools return a JSON string response, so parse the output correctly and use them in the arguments.',
  });

  const { messages } = await agent.invoke({
    messages: [{ role: 'user', content: 'Your question here' }],
  });

  console.log(messages[messages.length - 1].text);
}

main();
```

Each tool is a LangChain.js `DynamicStructuredTool`, so you can also bind the tools to a chat model yourself with `bindTools` and run the tool calls in your own loop. The unified API tools from [getUnifiedTools](#getunifiedtools) go to `createAgent` the same way.

## API Reference

### getTools

```typescript
getTools(
  integratedAccountId: string,
  config: {
    truto: {
      baseUrl?: string;
      token: string;
      noRetry?: boolean;
    };
    methods?: Array<'list' | 'get' | 'create' | 'update' | 'delete' | 'read' | 'write' | 'custom' | string>;
  }
): Promise<Record<string, Tool>>
```

Returns a promise that resolves to an object containing all available tools for the specified integrated account. Each tool is a Langchain.js Tool instance that can be used with Langchain.js supported LLMs.

#### Parameters

- `integratedAccountId` (string): The ID of the integrated account to get tools for
- `config` (object): Configuration object
  - `truto` (object): Truto API configuration
    - `baseUrl` (string, optional): Custom base URL for the Truto API
    - `token` (string): Truto API token
    - `noRetry` (boolean, optional): Send every call once, the reads and the loading of the tools included. See [Retries and writes](#retries-and-writes)
  - `methods` (array, optional): Array of method names to filter tools by. Can include:
    - Standard CRUD operations: 'list', 'get', 'create', 'update', 'delete'
    - Permission-based methods: 'read', 'write'
    - Custom methods: 'custom'
    - Specific custom method names (string)

#### Returns

A promise that resolves to a Record<string, Tool> where each key is the tool name and the value is a Langchain.js Tool instance.

#### Retries and writes

What a tool does after a failed call depends on the answer, and on whether the tool reads or writes. The methods `list`, `get` and `download` read. Every other method counts as a write: create, update, delete and all other custom methods, also one that only reads, such as a search.

| Answer | Reads | Writes |
| --- | --- | --- |
| `429`, `425` | Repeated after `Retry-After`, or after 10 seconds when there is none | The same, with the limit below |
| `409` | Repeated at once | Repeated at once |
| `408`, `502`, `503`, `504`, a broken connection | Repeated after `Retry-After`, or after about 1 and 2 seconds | Not repeated: the record may already exist |
| A timeout (30 seconds), any other error | Not repeated | Not repeated |

A tool sends 3 requests at most for one call, the first one included.

**What the model reads.** After a `408`, any `5xx`, a timeout or a broken connection, nobody knows whether a write went through. The same holds for an error body with `truto_write_result: unclear`, whatever its status; such a call is not repeated. The tool then returns the error with these two fields, so the model can look the record up first:

```json
{
  "truto_write_result": "unclear",
  "truto_write_message": "This write may have gone through, so the record may already exist. Check before you send it again."
}
```

The error of a custom method that only reads can have them too.

**The limit of a repeat after a `429` or `425`.** Some writes make several requests to the app. Such a call can get a `429` for a later request, after an earlier one already wrote. The whole call is then repeated, and its first part can be written twice. If that would do harm, set `noRetry: true`: every call is then sent once, the reads and the loading of the tools included.

```typescript
const tools = await getTools('<integrated_account_id>', {
  truto: { token: process.env.TRUTO_API_TOKEN as string, noRetry: true },
});
```

`noRetry` is for `getTools`. The tools of [getUnifiedTools](#getunifiedtools) send every call once.

### getUnifiedTools

```typescript
getUnifiedTools(
  integratedAccountId: string,
  config: {
    truto: {
      baseUrl?: string;
      token: string;
    };
    unifiedModel?: string;
    tools?: UnifiedToolName[];
  }
): Promise<Record<string, Tool>>
```

Returns tools for Truto's unified APIs on one connected account. Records come back in Truto's unified shape, so the same tools work for every app in a category, for example every CRM.

By default you get only the read tools, `list_unified_records` and `get_unified_record`. Ask for `create_unified_record`, `update_unified_record`, `delete_unified_record` or `run_unified_method` by name in `tools` when the agent should change data.

```typescript
import { getUnifiedTools } from '@truto/langchain-toolset';

const tools = await getUnifiedTools(INTEGRATED_ACCOUNT_ID, {
  truto: { token: process.env.TRUTO_API_TOKEN as string },
  unifiedModel: 'crm', // optional: the model then only picks the resource, e.g. contacts
});
// tools.list_unified_records, tools.get_unified_record

// To let the agent create and update records too:
const writeTools = await getUnifiedTools(INTEGRATED_ACCOUNT_ID, {
  truto: { token: process.env.TRUTO_API_TOKEN as string },
  tools: ['list_unified_records', 'get_unified_record', 'create_unified_record', 'update_unified_record'],
});
```

#### Parameters

- `integratedAccountId` (string): The connected account every call goes to. The model can't change it.
- `config` (object): Configuration object
  - `truto` (object): Truto API configuration
    - `baseUrl` (string, optional): Custom base URL for the Truto API
    - `token` (string): Truto API token
  - `unifiedModel` (string, optional): Pins the unified model, such as `crm` or `ticketing`. Without it, the model passes the unified model on each call.
  - `tools` (array, optional): The tools to give, from `UNIFIED_TOOL_NAMES`. `['list_unified_records', 'get_unified_record']` when left out. `run_unified_method` runs custom methods, which can write, so treat it as a write tool.

The tools call Truto's [Platform MCP server](https://truto.one/docs/guides/assistant/platform-mcp-server), so the token needs the `platform:operate` scope. API tokens have it.

## Running Examples

The repository includes example code in `packages/langchain/examples`. To run the examples:

1. First, install Bun if you haven't already:
   - Visit [bun.sh](https://bun.sh) to install Bun for your platform
   - Or use the following command:
   ```bash
   curl -fsSL https://bun.sh/install | bash
   ```

2. Install dependencies, from the repository root:
```bash
bun install
```

3. Set up your environment variables in `packages/langchain/.env` as described above.

4. Run the example, from `packages/langchain`:
```bash
bun run examples/index.ts
```

The example gets the tools for a connected account, gives them to an agent made with `createAgent`, and prints the tools the agent called and its answer.

## Development

This package lives in a repository with Truto's other agent framework packages. See the [repository README](https://github.com/trutohq/truto-langchainjs-toolset#development) to build and test it.

## License

MIT

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.
