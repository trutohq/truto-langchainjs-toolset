# Truto tools for AI agent frameworks

[![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/trutohq/truto-langchainjs-toolset) [![GitMCP](https://img.shields.io/endpoint?url=https://gitmcp.io/badge/trutohq/truto-langchainjs-toolset)](https://gitmcp.io/trutohq/truto-langchainjs-toolset)

npm packages that give an AI agent built with LangChain.js, the Vercel AI SDK, Mastra or the OpenAI Agents SDK tools to read and write your customers' apps through [Truto](https://truto.one). Use them when your agent must work in the CRM, HRIS, ATS, ticketing or accounting app each customer connected. Coding agents: read [AGENTS.md](./AGENTS.md) first.

One set of tools works for every app in a category: the same `list_unified_records` call lists contacts from whichever CRM your customer connected.

| Package | Framework |
| --- | --- |
| [`@truto/langchain-toolset`](packages/langchain) | LangChain.js |
| [`@truto/ai-sdk`](packages/ai-sdk) | Vercel AI SDK |
| [`@truto/mastra`](packages/mastra) | Mastra |
| [`@truto/openai-agents`](packages/openai-agents) | OpenAI Agents SDK |

Each package gives the read tools by default, `list_unified_records` and `get_unified_record`. You name the write tools when an agent should change data. Every call goes to the one connected account you pass in, and the model can't change it.

## Development

The packages share `packages/core`, which is bundled into each one and not published on its own.

Working on the repository uses Node.js 22.23.4 and Yarn 1.22.19 (pinned with [Volta](https://volta.sh)), and [Bun](https://bun.sh) for the tests.

```bash
yarn install
yarn build   # every package
yarn run check   # type check
yarn test    # bun test, no network calls
```

## License

MIT
