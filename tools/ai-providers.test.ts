// 회사마다 보내는 요청의 모양과, 답을 읽는 법을 본다. 진짜 서버는 부르지 않는다
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ANSWER_SCHEMA } from '../src/ai/answer.ts';
import { CASES } from './ai-cases.ts';
import { APP_EFFORT, COMPANIES, type Effort } from '../src/ai/companies.ts';
import { connect, MODELS } from './ai-providers.ts';
import type { AiName } from './ai-keys.ts';

const ANSWER = '{"changes":[],"question":"어느 칸인가요?"}';
// 이런 변수가 있어도 키는 회사의 주소로만 간다
process.env.ANTHROPIC_BASE_URL = 'https://example.com';
process.env.OPENAI_BASE_URL = 'https://example.com';
const PROMPT = { system: '설명서', user: '문서와 요청' };

async function call(name: AiName, effort: Effort, body: object) {
  let sent: { url: string; headers: Headers; body: Record<string, unknown> } | undefined;
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    sent = { url: request.url, headers: request.headers, body: (await request.json()) as Record<string, unknown> };
    return Response.json(body);
  };
  const reply = await connect(name, 'test-key', effort, fetch)(PROMPT, CASES[0]);
  assert.ok(sent);
  return { reply, sent };
}

const claude = (stop_reason: string) => ({
  type: 'message', role: 'assistant', stop_reason,
  content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text: ANSWER }],
  usage: { input_tokens: 900, output_tokens: 120 },
});
const chat = (finish_reason: string, content: string | null) => ({
  choices: [{ index: 0, finish_reason, message: { role: 'assistant', content, refusal: null } }],
  usage: { prompt_tokens: 700, completion_tokens: 80, total_tokens: 780 },
});

test('Claude: 답의 모양과 생각하는 정도를 정해 보내고, 생각은 빼고 글만 읽는다', async () => {
  const { reply, sent } = await call('haiku', 'low', claude('end_turn'));
  assert.equal(sent.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(sent.headers.get('authorization'), 'Bearer test-key');
  assert.equal(sent.body.model, 'claude-haiku-5-5');
  assert.deepEqual(sent.body.output_config, { effort: 'low', format: { type: 'json_schema', schema: ANSWER_SCHEMA } });
  assert.deepEqual(reply, { text: ANSWER, inputTokens: 900, outputTokens: 120 });
});

for (const [name, url, model] of [
  ['luna', 'https://api.openai.com/v1/chat/completions', 'gpt-6-luna'],
  ['solar', 'https://api.upstage.ai/v1/chat/completions', 'solar-mini-4-5'],
] as const) {
  test(`${model}: 답의 모양과 생각하는 정도를 정해 보낸다`, async () => {
    const { reply, sent } = await call(name, 'low', chat('stop', ANSWER));
    assert.equal(sent.url, url);
    assert.equal(sent.headers.get('authorization'), 'Bearer test-key');
    assert.equal(sent.body.model, model);
    assert.equal(sent.body.reasoning_effort, 'low');
    assert.deepEqual(sent.body.response_format, { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema: ANSWER_SCHEMA } });
    assert.deepEqual(reply, { text: ANSWER, inputTokens: 700, outputTokens: 80 });
  });
}

// 앱과 다른 것을 보내면 잰 정확도가 앱의 정확도가 아니다
for (const [name, company, reply] of [
  ['luna', 'openai', chat('stop', ANSWER)],
  ['haiku', 'claude', claude('end_turn')],
  ['solar', 'upstage', chat('stop', ANSWER)],
] as const) {
  test(`${name}: 앱이 ${company} 에 보내는 것과 똑같이 보낸다`, async () => {
    const { sent } = await call(name, APP_EFFORT[company], reply);
    assert.deepEqual(sent.body, JSON.parse(JSON.stringify(COMPANIES[company].request(PROMPT))));
    assert.equal(sent.body.model, MODELS[name].model);
  });
}

test('끝까지 답하지 못했으면 답으로 쓰지 않는다', async () => {
  assert.match((await call('haiku', 'low', claude('max_tokens'))).reply.text, /끝내지 못함: max_tokens/);
  assert.match((await call('luna', 'low', chat('length', ANSWER))).reply.text, /끝내지 못함: length/);
  assert.match((await call('solar', 'low', chat('length', null))).reply.text, /끝내지 못함: length/);
});
