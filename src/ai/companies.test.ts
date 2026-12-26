import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ANSWER_SCHEMA } from './answer.ts';
import { COMPANIES, type Company } from './companies.ts';

const PROMPT = { system: '설명서', user: '문서와 요청' };
const ANSWER = '{"changes":[],"question":"어느 칸인가요?"}';
const chat = (finish_reason: string, message: object) => ({ choices: [{ index: 0, finish_reason, message }] });
const claude = (stop_reason: string, ...content: object[]) => ({ type: 'message', role: 'assistant', stop_reason, content });

const chatBody = (model: string, effort: string) => ({
  model,
  messages: [{ role: 'system', content: '설명서' }, { role: 'user', content: '문서와 요청' }],
  response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema: ANSWER_SCHEMA } },
  reasoning_effort: effort,
});

test('회사마다 그 회사가 받는 모양으로 부탁한다. OpenAI 에는 대화를 남기지 말라고 한다', () => {
  assert.deepEqual(COMPANIES.openai.request(PROMPT), { ...chatBody('gpt-6-luna', 'medium'), max_completion_tokens: 8000, store: false });
  assert.deepEqual(COMPANIES.upstage.request(PROMPT), { ...chatBody('solar-mini-4-5', 'low'), max_tokens: 8000 });
  assert.deepEqual(COMPANIES.claude.request(PROMPT), {
    model: 'claude-haiku-5-5',
    max_tokens: 8000,
    system: '설명서',
    messages: [{ role: 'user', content: '문서와 요청' }],
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: ANSWER_SCHEMA } },
  });
});

test('답의 글만 읽는다. Claude 의 생각은 빼고, 나뉜 글은 잇는다', () => {
  for (const company of ['openai', 'upstage'] as const) {
    assert.equal(COMPANIES[company].answer(chat('stop', { content: ANSWER })), ANSWER);
  }
  const parts = [{ type: 'thinking', thinking: '생각' }, { type: 'text', text: ANSWER.slice(0, 9) }, { type: 'text', text: ANSWER.slice(9) }];
  assert.equal(COMPANIES.claude.answer(claude('end_turn', ...parts)), ANSWER);
});

test('끝까지 답하지 못했거나 답이 아닌 것은 답으로 읽지 않는다', () => {
  const broken: [Company, unknown][] = [
    ['openai', chat('length', { content: ANSWER })],
    ['openai', chat('stop', { content: null, refusal: '거절' })],
    ['upstage', chat('length', { content: null })],
    ['claude', claude('max_tokens', { type: 'text', text: ANSWER })],
    ['claude', claude('refusal')],
    ['claude', { stop_reason: 'end_turn' }],
    ['claude', claude('end_turn', { type: 'thinking', thinking: '생각' })],
  ];
  for (const company of ['openai', 'claude', 'upstage'] as const) {
    for (const body of [undefined, null, 'x', {}, { choices: [] }]) broken.push([company, body]);
  }
  for (const [company, body] of broken) {
    assert.match(COMPANIES[company].answer(body), /끝내지 못함/, `${company} ${JSON.stringify(body)}`);
  }
});
