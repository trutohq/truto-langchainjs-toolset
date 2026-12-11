import { ChatOpenAI } from '@langchain/openai'
import { createAgent } from 'langchain'
import { values } from 'lodash-es'
import { getTools } from '../src'
import ora from 'ora'

// Make sure to set the OPENAI_API_KEY environment variable
const llm = new ChatOpenAI({
  model: 'o3-mini',
})

const INTEGRATED_ACCOUNT_ID = '64f860f2-7556-466d-83f0-245322e8f160'

const HUMAN_PROMPT =
  'Is 2fa enabled for all the users in my cloudflare account?'

async function main() {
  const spinner = ora('...').start()

  spinner.info('Question: ' + HUMAN_PROMPT)

  spinner.start('Fetching tools')

  // Truto's magic sauce to get all available tools for a customer connection
  const tools = await getTools(INTEGRATED_ACCOUNT_ID, {
    truto: {
      baseUrl: process.env.TRUTO_API_BASE_URL,
      token: process.env.TRUTO_API_TOKEN as string,
    },
  })

  const agent = createAgent({
    model: llm,
    tools: values(tools),
    systemPrompt:
      'You are an assistant who uses the available tools to give the user an answer. Make sure you respect the arguments required for a tool call, use them to filter down the results wherever necessary. All the tools return a JSON string response, so parse the output correctly and use them in the arguments.',
  })

  spinner.start('Thinking...')

  // The agent calls the tools it needs, as many times as it needs, then answers
  const { messages } = await agent.invoke({
    messages: [{ role: 'user', content: HUMAN_PROMPT }],
  })

  for (const message of messages) {
    if (message.type === 'tool') {
      spinner.succeed(`Called tool ${message.name}`)
    }
  }

  spinner.succeed('Answer: ' + messages[messages.length - 1].text)
}

main()
