# Truto Toolset for LangChain.js

A powerful toolset for integrating Truto's Proxy APIs with Langchain.js applications. This package provides all the Proxy APIs configured to be used as a tool on Truto as tools to Langchain, and tools for Truto's unified APIs (see [getUnifiedTools](#getunifiedtools)). Read more about configuring tools on Truto [here](https://truto.one/docs/guides/tools/overview).

![tool_calling](https://github.com/user-attachments/assets/929974df-20b3-4fbc-917c-cf7c0254fc49)


## Installation

```bash
npm install @truto/langchain-toolset @langchain/core
# or
yarn add @truto/langchain-toolset @langchain/core
```

`@langchain/core` 1.x is a peer dependency, so the tools use the same copy as the rest of your LangChain app.

## Prerequisites

- Node.js 22.12 or later, with any package manager (npm, Yarn, pnpm or Bun)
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

Here's a complete example showing how to use the toolset with Langchain.js, including handling multiple tool executions:

To create or modify tools, please refer this [Truto guide](https://truto.one/docs/guides/tools/overview).

```typescript
import { ChatOpenAI } from '@langchain/openai';
import {
  type BaseMessage,
  HumanMessage,
  SystemMessage,
} from '@langchain/core/messages';
import { isEmpty, values } from 'lodash-es';
import type { ToolCall } from '@langchain/core/messages/tool';
import { getTools } from '@truto/langchain-toolset';

// Initialize the LLM
const llm = new ChatOpenAI({
  model: 'o3-mini',
});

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

  // Bind tools to the LLM
  const llmWithTools = llm.bindTools(values(tools));

  // Create your messages
  const messages: BaseMessage[] = [
    new SystemMessage(
      'You are an assistant who uses the available tools to give the user an answer. Make sure you respect the arguments required for a tool call, use them to filter down the results wherever necessary. All the tools return a JSON string response, so parse the output correctly and use them in the arguments.'
    ),
    new HumanMessage('Your question here'),
  ];

  let toolCalls: ToolCall[] = [];
  do {
    // Execute any pending tool calls
    for (const toolCall of toolCalls) {
      const toolResponse = await tools[toolCall.name].invoke(toolCall);
      console.log('\n===================\n');
      console.log(
        'Called tool',
        toolCall.name,
        toolCall.args,
        toolResponse.content
      );
      messages.push(toolResponse);
    }

    // Get the next AI response
    const aiMessage = await llmWithTools.invoke(messages);
    messages.push(aiMessage);

    // Check if there are more tool calls to execute
    if (isEmpty(aiMessage.tool_calls)) {
      console.log('\n\n===================\n\n');
      console.log(aiMessage.content);
      break;
    }
    toolCalls = aiMessage.tool_calls || [];
  } while (!isEmpty(toolCalls));
}

main();
```

This example demonstrates:
- How to initialize the tools with Truto credentials
- How to bind tools to a Langchain.js LLM
- How to handle multiple tool calls in sequence
- How to process tool responses and continue the conversation
- How to properly handle the conversation flow until all tool calls are complete

## API Reference

### getTools

```typescript
getTools(
  integratedAccountId: string,
  config: {
    truto: {
      baseUrl?: string;
      token: string;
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
  - `methods` (array, optional): Array of method names to filter tools by. Can include:
    - Standard CRUD operations: 'list', 'get', 'create', 'update', 'delete'
    - Permission-based methods: 'read', 'write'
    - Custom methods: 'custom'
    - Specific custom method names (string)

#### Returns

A promise that resolves to a Record<string, Tool> where each key is the tool name and the value is a Langchain.js Tool instance.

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

The example demonstrates how to:
- Initialize the tools with Truto credentials
- Bind tools to a Langchain.js LLM
- Make tool calls and handle responses
- Process multi-turn conversations with tool usage

## Development

This package lives in a repository with Truto's other agent framework packages. See the [repository README](https://github.com/trutohq/truto-langchainjs-toolset#development) to build and test it.

## License

MIT

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.
