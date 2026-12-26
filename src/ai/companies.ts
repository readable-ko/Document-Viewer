// AI 회사마다 다른 것. 앱과 정확도 시험(tools/ai-eval.ts)이 같은 요청을 보낸다. 요청을 고치면 정확도를 다시 재야 한다.
// 키를 보고 회사를 알아보는 일과 보내는 주소는 안드로이드 쪽(Company.java)에만 있다.
import { ANSWER_SCHEMA, type Prompt } from './answer.ts';

export type Company = 'openai' | 'claude' | 'upstage';
export type Effort = 'none' | 'low' | 'medium';

// 앱이 쓰는 생각하는 정도. 정확도 시험에서 회사마다 나은 것을 골랐다
export const APP_EFFORT = { openai: 'medium', claude: 'medium', upstage: 'low' } as const satisfies Record<Company, Effort>;

// 생각에 쓴 토큰도 이 안에서 나간다. 모자라면 답이 잘리므로 넉넉히 둔다
const MAX_TOKENS = 8000;

const chatRequest = (model: string, { system, user }: Prompt, effort: Effort) => ({
  model,
  messages: [{ role: 'system' as const, content: system }, { role: 'user' as const, content: user }],
  response_format: { type: 'json_schema' as const, json_schema: { name: 'answer', strict: true, schema: ANSWER_SCHEMA } },
  reasoning_effort: effort,
});

export const openaiRequest = (prompt: Prompt, effort: Effort) => ({
  ...chatRequest('gpt-6-luna', prompt, effort),
  max_completion_tokens: MAX_TOKENS,
  store: false, // OpenAI 서버에 대화를 남기지 않는다
});

// Upstage 표준 모델은 보낸 글을 원래 저장하지 않는다
export const upstageRequest = (prompt: Prompt, effort: Effort) => ({
  ...chatRequest('solar-mini-4-5', prompt, effort),
  max_tokens: MAX_TOKENS,
});

export const claudeRequest = ({ system, user }: Prompt, effort: Exclude<Effort, 'none'>) => ({
  model: 'claude-haiku-5-5',
  max_tokens: MAX_TOKENS,
  system,
  messages: [{ role: 'user' as const, content: user }],
  output_config: { effort, format: { type: 'json_schema' as const, schema: ANSWER_SCHEMA } },
});

export const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined;

// 끝까지 답하지 못했으면 답 대신 까닭을 적는다. 그 글은 JSON 이 아니라서 checkAnswer 가 버린다
const unfinished = (why: unknown) => `답을 끝내지 못함: ${String(why)}`;

export function chatAnswer(body: unknown): string {
  const choices = field(body, 'choices');
  const choice: unknown = Array.isArray(choices) ? choices[0] : undefined;
  const message = field(choice, 'message');
  const content = field(message, 'content');
  if (field(choice, 'finish_reason') === 'stop' && typeof content === 'string') return content;
  return unfinished(field(message, 'refusal') ?? field(choice, 'finish_reason'));
}

export function claudeAnswer(body: unknown): string {
  const content = field(body, 'content');
  const blocks: unknown[] = Array.isArray(content) ? content : [];
  const text = blocks.map((block) => (field(block, 'type') === 'text' ? field(block, 'text') : '')).join('');
  return field(body, 'stop_reason') === 'end_turn' && text ? text : unfinished(field(body, 'stop_reason'));
}

type CompanyInfo = {
  name: string; // 뒤에 "가", "로", "에"를 붙여 쓴다
  receiver: string; // 동의 창에 적는 받는 곳
  keyPage: string;
  billingPage: string;
  request: (prompt: Prompt) => object;
  answer: (body: unknown) => string;
};

export const COMPANIES: Record<Company, CompanyInfo> = {
  openai: {
    name: 'OpenAI',
    receiver: '미국 회사 OpenAI로',
    keyPage: 'https://platform.openai.com/api-keys',
    billingPage: 'https://platform.openai.com/settings/organization/billing/overview',
    request: (prompt) => openaiRequest(prompt, APP_EFFORT.openai),
    answer: chatAnswer,
  },
  claude: {
    name: 'Claude',
    receiver: '미국 회사 Anthropic으로',
    keyPage: 'https://platform.claude.com/settings/keys',
    billingPage: 'https://platform.claude.com/settings/billing',
    request: (prompt) => claudeRequest(prompt, APP_EFFORT.claude),
    answer: claudeAnswer,
  },
  upstage: {
    name: 'Upstage',
    receiver: '한국 회사 Upstage로',
    keyPage: 'https://console.upstage.ai/api-keys',
    billingPage: 'https://console.upstage.ai/billing',
    request: (prompt) => upstageRequest(prompt, APP_EFFORT.upstage),
    answer: chatAnswer,
  },
};
