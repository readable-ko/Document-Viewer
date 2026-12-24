// 정확도 시험에서 진짜 AI 를 부르는 부분. 앱에는 들어가지 않는다.
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { ANSWER_SCHEMA } from '../src/ai/answer.ts';
import type { Complete, Reply } from './ai-eval.ts';
import type { AiName } from './ai-keys.ts';

// none 은 생각하지 않고 바로 답한다. haiku 는 low 가 가장 낮다
export const EFFORTS = ['none', 'low', 'medium'] as const;
export type Effort = (typeof EFFORTS)[number];

type Model = {
  model: string;
  baseURL: string; // 적어 두지 않으면 SDK 가 환경 변수의 주소를 쓴다. 키가 다른 곳으로 가면 안 된다
  price: { input: number; output: number }; // 100만 토큰당 달러. 2026-12-24 공식 값, 세금 빼고
};
export const MODELS: Record<AiName, Model> = {
  haiku: { model: 'claude-haiku-5-5', baseURL: 'https://api.anthropic.com', price: { input: 0.1, output: 0.5 } },
  luna: { model: 'gpt-6-luna', baseURL: 'https://api.openai.com/v1', price: { input: 0.1, output: 0.5 } },
  solar: { model: 'solar-mini-4-5', baseURL: 'https://api.upstage.ai/v1', price: { input: 0.1, output: 0.4 } },
};

// 생각에 쓴 토큰도 이 안에서 나간다. 모자라면 답이 잘리므로 넉넉히 둔다
const MAX_TOKENS = 8000;

// 끝까지 답하지 못했으면 까닭을 글자로 돌려준다. JSON 이 아니라서 답 검사에서 버려진다
const unfinished = (why: string | null) => `답을 끝내지 못함: ${why}`;

export function connect(name: AiName, apiKey: string, effort: Effort, fetch?: typeof globalThis.fetch): Complete {
  const { model, baseURL } = MODELS[name];
  if (name === 'haiku') {
    if (effort === 'none') throw new Error('haiku 는 low 나 medium 으로 시험해 주세요');
    const client = new Anthropic({ apiKey, baseURL, fetch });
    return async ({ system, user }): Promise<Reply> => {
      const res = await client.messages.create({
        model,
        max_tokens: MAX_TOKENS,
        system,
        messages: [{ role: 'user', content: user }],
        output_config: { effort, format: { type: 'json_schema', schema: ANSWER_SCHEMA } },
      });
      const text = res.content.map((block) => (block.type === 'text' ? block.text : '')).join('');
      return {
        text: res.stop_reason === 'end_turn' ? text : unfinished(res.stop_reason),
        inputTokens: res.usage.input_tokens,
        outputTokens: res.usage.output_tokens,
      };
    };
  }

  const client = new OpenAI({ apiKey, baseURL, fetch });
  return async ({ system, user }): Promise<Reply> => {
    const res = await client.chat.completions.create({
      model,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema: ANSWER_SCHEMA } },
      reasoning_effort: effort,
      // OpenAI 서버에 대화를 남기지 않는다. Upstage 표준 모델은 원래 저장하지 않는다
      ...(name === 'luna' ? { max_completion_tokens: MAX_TOKENS, store: false } : { max_tokens: MAX_TOKENS }),
    });
    const choice = res.choices[0];
    return {
      text: choice?.finish_reason === 'stop' ? (choice.message.content ?? unfinished(choice.message.refusal)) : unfinished(choice?.finish_reason ?? null),
      inputTokens: res.usage?.prompt_tokens ?? 0,
      outputTokens: res.usage?.completion_tokens ?? 0,
    };
  };
}
