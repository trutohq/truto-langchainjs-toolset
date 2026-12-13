# AGENTS.md

Guide for coding agents (Claude Code, Cursor, Codex and others) working in this repository or using its packages.

## What this repository is

npm packages that turn [Truto](https://truto.one) into tools for AI agent frameworks. Each tool call goes to one connected account (an "integrated account": one customer's CRM, HRIS, ATS, ticketing or accounting app).

| Package | Framework | Entry point |
| --- | --- | --- |
| `@truto/langchain-toolset` (`packages/langchain`) | LangChain.js | `getTools` (Proxy API tools), `getUnifiedTools` |
| `@truto/ai-sdk` (`packages/ai-sdk`) | Vercel AI SDK | `getUnifiedTools` |
| `@truto/mastra` (`packages/mastra`) | Mastra | `getUnifiedTools` |
| `@truto/openai-agents` (`packages/openai-agents`) | OpenAI Agents SDK | `getUnifiedTools` |

`packages/core` holds the shared code. It is bundled into each package and is not published.

Use these packages when an agent you build must read or write your customers' apps. If you only need an MCP client (Claude, Cursor, ChatGPT) to reach one account, create an MCP token for the account instead (`POST /integrated-account/:id/mcp`); no package is needed.

## Authenticate against Truto

1. A person signs up at https://app.truto.one/signup (free, no card). An agent cannot finish the form.
2. Create an API token in the Truto dashboard and keep it in `TRUTO_API_TOKEN`. Never commit it. The packages send it as `Authorization: Bearer <token>` to `https://api.truto.one`.
3. Connect a test account (the Truto CLI: `truto login`, then follow the `truto-quickstart` skill) and use its id as the integrated account id.
4. Unified API tools need the Pro add-on, or its 30-day trial on the Free plan. Without it, Truto answers `402` with `truto_error_code: "unified_add_on_required"`. `getTools` in `@truto/langchain-toolset` uses the Proxy API, which works on every plan.

Agent quickstart: https://truto.one/setup.md. Docs MCP server: `https://docs-mcp.truto.one/mcp`. Docs index for LLMs: https://truto.one/docs/llms.txt. Truto's agent skills: https://github.com/trutohq/truto-skills.

## Run and test

Node.js 22.23.4 and Yarn 1.22.19 (pinned with Volta), and Bun for the tests.

```bash
yarn install --frozen-lockfile
yarn run check   # tsc --noEmit
yarn build       # builds every published package
bun test         # no network calls
```

## Rules for changes

- Releasing is automatic: on every push to `main`, a workflow publishes each package whose `version` is not on npm yet. Change a package's `version` only when you mean to publish it.
- Keep every package's public API the same across frameworks: the same tool names (`UNIFIED_TOOL_NAMES`) and the same read-only default.
- The integrated account id is fixed when the tools are built. Never let the model choose it.
- No secrets, tokens or customer data in code, tests or fixtures.
