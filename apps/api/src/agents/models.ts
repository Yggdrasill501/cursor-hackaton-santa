import type { ModelKey, ToolDef } from "@repo/contract";
import OpenAI from "openai";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import type { ResponseInputItem } from "openai/resources/responses/responses";

// The only place provider model IDs appear. One client library (openai), three base URLs.
// xAI and Ollama speak Chat Completions with JSON Schema tools; OpenAI's GPT-6 models accept
// function tools only on the Responses API, so they go through that, statelessly (store: false).

interface ModelConfig {
  provider: "openai" | "xai" | "ollama";
  model: string;
  baseURL: () => string | undefined;
  /** null: no key needed (Ollama, inside Santa's walls). */
  apiKeyEnv: string | null;
  reasoningEffort?: "low";
}

export const MODEL_CONFIG: Record<ModelKey, ModelConfig> = {
  sol: {
    provider: "openai",
    model: "gpt-6.2-sol",
    baseURL: () => undefined,
    apiKeyEnv: "OPENAI_API_KEY",
    reasoningEffort: "low",
  },
  luna: {
    provider: "openai",
    model: "gpt-6-luna",
    baseURL: () => undefined,
    apiKeyEnv: "OPENAI_API_KEY",
    reasoningEffort: "low",
  },
  grok: {
    provider: "xai",
    model: "grok-4.20-0309-non-reasoning",
    baseURL: () => "https://api.x.ai/v1",
    apiKeyEnv: "XAI_API_KEY",
  },
  llama: {
    provider: "ollama",
    model: "llama3.1:8b",
    baseURL: () =>
      `${(process.env.OLLAMA_HOST || "http://localhost:11434").replace(/\/+$/, "")}/v1`,
    apiKeyEnv: null,
  },
};

/** "XAI_API_KEY not set" if the model can't run here, else null. */
export function missingKey(model: ModelKey): string | null {
  const env = MODEL_CONFIG[model].apiKeyEnv;
  return env && !process.env[env] ? `${env} not set` : null;
}

export type ChatMessage = ChatCompletionMessageParam;

export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface ChatTurn {
  content: string | null;
  tool_calls: ToolCall[];
}

export interface ChatRequest {
  model: ModelKey;
  messages: ChatMessage[];
  tools: ToolDef[];
  signal: AbortSignal;
}

/** One model turn. Tests swap in a scripted client; production uses openAiChat. */
export interface ChatClient {
  complete(request: ChatRequest): Promise<ChatTurn>;
}

const clients = new Map<ModelKey, OpenAI>();

function clientFor(model: ModelKey): OpenAI {
  let client = clients.get(model);
  if (!client) {
    const config = MODEL_CONFIG[model];
    client = new OpenAI({
      apiKey: config.apiKeyEnv ? process.env[config.apiKeyEnv] : "ollama",
      baseURL: config.baseURL(),
      maxRetries: 1,
    });
    clients.set(model, client);
  }
  return client;
}

/** Our chat history as Responses API input items. Stateless: nothing is stored at OpenAI. */
function toResponsesInput(messages: ChatMessage[]): ResponseInputItem[] {
  const items: ResponseInputItem[] = [];
  for (const m of messages) {
    if (m.role === "system" || m.role === "user") {
      items.push({
        role: m.role,
        content: typeof m.content === "string" ? m.content : "",
      });
    } else if (m.role === "assistant") {
      for (const call of m.tool_calls ?? []) {
        if (call.type !== "function") continue;
        items.push({
          type: "function_call",
          call_id: call.id,
          name: call.function.name,
          arguments: call.function.arguments,
        });
      }
    } else if (m.role === "tool") {
      items.push({
        type: "function_call_output",
        call_id: m.tool_call_id,
        output: typeof m.content === "string" ? m.content : "",
      });
    }
  }
  return items;
}

/** GPT-6 models take function tools only on the Responses API. */
async function completeResponses({
  model,
  messages,
  tools,
  signal,
}: ChatRequest): Promise<ChatTurn> {
  const config = MODEL_CONFIG[model];
  const response = await clientFor(model).responses.create(
    {
      model: config.model,
      store: false,
      input: toResponsesInput(messages),
      tools: tools.map((t) => ({
        type: "function" as const,
        name: t.name,
        description: t.description,
        parameters: t.input_schema as unknown as Record<string, unknown>,
        strict: false,
      })),
      tool_choice: "required",
      parallel_tool_calls: false,
      ...(config.reasoningEffort
        ? { reasoning: { effort: config.reasoningEffort } }
        : {}),
    },
    { signal },
  );
  const tool_calls: ToolCall[] = [];
  for (const item of response.output) {
    if (item.type === "function_call") {
      tool_calls.push({
        id: item.call_id,
        name: item.name,
        arguments: item.arguments || "{}",
      });
    }
  }
  return { content: response.output_text || null, tool_calls };
}

/** xAI and Ollama: Chat Completions with JSON Schema tools. */
async function completeChat({
  model,
  messages,
  tools,
  signal,
}: ChatRequest): Promise<ChatTurn> {
  const config = MODEL_CONFIG[model];
  const completion = await clientFor(model).chat.completions.create(
    {
      model: config.model,
      messages,
      tools: tools.map((t) => ({
        type: "function" as const,
        function: {
          name: t.name,
          description: t.description,
          parameters: t.input_schema as unknown as Record<string, unknown>,
        },
      })),
      parallel_tool_calls: false,
      // Ollama ignores tool_choice; xAI must act through tools.
      ...(config.provider === "ollama"
        ? {}
        : { tool_choice: "required" as const }),
    },
    { signal },
  );
  const message = completion.choices[0]?.message;
  if (!message) throw new Error("empty completion");
  const tool_calls: ToolCall[] = [];
  for (const [i, call] of (message.tool_calls ?? []).entries()) {
    if (call.type !== "function") continue;
    tool_calls.push({
      id: call.id || `call_${i}`,
      name: call.function.name,
      arguments: call.function.arguments || "{}",
    });
  }
  return { content: message.content ?? null, tool_calls };
}

export const openAiChat: ChatClient = {
  complete(request) {
    return MODEL_CONFIG[request.model].provider === "openai"
      ? completeResponses(request)
      : completeChat(request);
  },
};
