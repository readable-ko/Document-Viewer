// GPT-6 Luna 에게 보내는 요청과 답 읽기. 앱과 정확도 시험(tools/ai-eval.ts)이 같은 것을 쓴다.
// 여기를 고치면 정확도를 다시 재야 한다.
import { ANSWER_SCHEMA, type Prompt } from './answer.ts';

export type Effort = 'none' | 'low' | 'medium';

// 생각에 쓴 토큰도 이 안에서 나간다. 모자라면 답이 잘리므로 넉넉히 둔다
export const MAX_TOKENS = 8000;

// OpenAI 와 같은 모양을 받는 회사가 함께 쓰는 부분
export const chatRequest = (model: string, { system, user }: Prompt, effort: Effort) => ({
  model,
  messages: [{ role: 'system' as const, content: system }, { role: 'user' as const, content: user }],
  response_format: { type: 'json_schema' as const, json_schema: { name: 'answer', strict: true, schema: ANSWER_SCHEMA } },
  reasoning_effort: effort,
});

export const lunaRequest = (prompt: Prompt, effort: Effort = 'medium') => ({
  ...chatRequest('gpt-6-luna', prompt, effort),
  max_completion_tokens: MAX_TOKENS,
  store: false, // OpenAI 서버에 대화를 남기지 않는다
});

export const field = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined;

// 답의 글자. 끝까지 답하지 못했으면 까닭을 적는다. 그 글은 JSON 이 아니라서 checkAnswer 가 버린다
export function completionText(body: unknown): string {
  const choices = field(body, 'choices');
  const choice: unknown = Array.isArray(choices) ? choices[0] : undefined;
  const message = field(choice, 'message');
  const content = field(message, 'content');
  if (field(choice, 'finish_reason') === 'stop' && typeof content === 'string') return content;
  return unfinished(field(message, 'refusal') ?? field(choice, 'finish_reason'));
}

export const unfinished = (why: unknown) => `답을 끝내지 못함: ${String(why)}`;
