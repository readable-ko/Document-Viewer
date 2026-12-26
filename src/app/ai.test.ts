import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { Company } from '../ai/companies.ts';
import { agree, AiKeyError, aiSetup, askAi, checkAiKey, failure, localToday } from './ai.ts';

const ALL = ['openai', 'claude', 'upstage'] as const;
const NAMES: Record<Company, string> = { openai: 'OpenAI', claude: 'Claude', upstage: 'Upstage' };

const said = (company: Company, status: number, error: object) => failure(company, status, JSON.stringify({ error }));
const claudeError = (status: number, type: string, message: string, more: object = {}) =>
  failure('claude', status, JSON.stringify({ type: 'error', error: { type, message, ...more } }));
const badKey = (e: Error) => {
  assert.ok(e instanceof AiKeyError, e.message);
  return e.badKey;
};

test('키가 틀렸을 때만 키를 다시 넣게 하고, 서버가 준 글의 키는 보여 주지 않는다', () => {
  for (const company of ALL) {
    const error = { message: 'Incorrect API key provided: sk-abc***xyz or up_abc***xyz', code: 'invalid_api_key' };
    for (const status of [401, 403]) assert.ok(said(company, status, error) instanceof AiKeyError);
    for (const status of [400, 429, 500, 503]) assert.ok(!(said(company, status, error) instanceof AiKeyError));
    for (const status of [400, 401, 403, 404, 429, 500]) assert.doesNotMatch(said(company, status, error).message, /sk-|up_/);
  }
});

test('모르는 키라는 답은 그 회사의 이름으로 알린다', () => {
  const wrong: Record<Company, Error> = {
    openai: said('openai', 401, { code: 'invalid_api_key', message: 'Incorrect API key provided: sk-abc***xyz. You can find your API key at' }),
    upstage: said('upstage', 401, { code: 'invalid_api_key', message: 'The API key is invalid' }),
    claude: claudeError(401, 'authentication_error', 'invalid x-api-key'),
  };
  for (const company of ALL) {
    assert.match(wrong[company].message, new RegExp(`${NAMES[company]}가 모르는 키예요`));
    assert.equal(badKey(wrong[company]), true);
  }
});

test('기한이 끝난 키는 그 회사에서 새로 만들라고 한다', () => {
  for (const e of [
    said('openai', 401, { code: null, message: 'Your API key has expired. Please create a new one.' }),
    claudeError(401, 'authentication_error', 'API key has expired'),
  ]) {
    assert.match(e.message, /기한이 끝난 키예요/);
    assert.equal(badKey(e), true);
  }
});

test('권한이 모자란 키는 못 쓰는 키로 치지 않는다', () => {
  const scope = said('openai', 401, { code: 'missing_scope', message: 'You have insufficient permissions for this operation. Missing scopes: model.request.' });
  assert.match(scope.message, /권한이 없어요\. OpenAI.*All/);
  assert.equal(badKey(scope), false);
  const claude = claudeError(403, 'permission_error', 'Your API key does not have permission to use the specified resource.');
  assert.match(claude.message, /권한이 없어요\. Claude/);
  assert.equal(badKey(claude), false);
});

test('모르는 까닭은 그 회사가 보낸 말을 보여 주되 키는 지운다', () => {
  // OpenAI 는 짧은 키를 가리지 않고 되돌려 준다
  const other = said('openai', 401, { message: 'Your IP is not authorized. Key sk-short1' });
  assert.match(other.message, /OpenAI가 보낸 말: Your IP is not authorized\. Key \(키\)/);
  assert.equal(badKey(other), false);
  assert.match(said('upstage', 404, { code: 'model_not_found', message: 'The model does not exist up_short1' }).message, /Upstage가 보낸 말: The model does not exist \(키\)/);
  assert.match(claudeError(404, 'not_found_error', 'model: claude').message, /Claude가 보낸 말: model: claude/);
  for (const company of ALL) assert.match(failure(company, 401, '').message, new RegExp(`${NAMES[company]}가 이 키를 받지 않았어요\\. 키를 다시 넣어`));
});

test('돈이 없으면 그 회사에서 충전하라고 한다', () => {
  const broke: [Company, Error][] = [
    ['openai', said('openai', 429, { code: 'insufficient_quota', message: 'You exceeded your current quota' })],
    ['openai', said('openai', 429, { code: 'credit_balance_exhausted', message: '' })],
    ['claude', claudeError(402, 'billing_error', 'There is an issue with your billing')],
    ['claude', claudeError(400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API.')],
    ['upstage', said('upstage', 403, { code: 'api_key_is_not_allowed', message: 'API key is not allowed' })],
  ];
  for (const [company, e] of broke) {
    assert.match(e.message, new RegExp(`${NAMES[company]}에서 충전`));
    assert.ok(!(e instanceof AiKeyError));
  }
  assert.match(broke[4][1].message, /카드를 등록/); // Upstage 는 카드만 등록해도 쓸 수 있다
});

test('정해 둔 한도를 다 쓴 것과 잠깐 붐비는 것을 나눠 알린다', () => {
  assert.match(said('upstage', 429, { code: 'usage_limit_exceeded', message: '' }).message, /Upstage에 정해 둔 한 달 한도를 다 썼어요/);
  for (const e of [
    claudeError(400, 'invalid_request_error', 'You have reached your specified API usage limits. You will regain access on 2026-09-01 at 00:00 UTC.'),
    claudeError(400, 'invalid_request_error', 'You have reached your specified workspace API usage limits. You will regain access on 2026-09-01.'),
    claudeError(429, 'rate_limit_error', 'You have reached your API usage limits: ...', { details: { error_code: 'enforced_spend_limit_reached' } }),
  ]) assert.match(e.message, /Claude에 정해 둔 한 달 한도를 다 썼어요/);

  assert.match(said('openai', 429, { code: 'rate_limit_exceeded', message: '' }).message, /조금 뒤/);
  assert.match(said('upstage', 429, { code: 'too_many_requests', message: '' }).message, /조금 뒤/);
  assert.match(claudeError(429, 'rate_limit_error', 'This request would exceed your rate limit').message, /조금 뒤/);
  assert.match(claudeError(529, 'overloaded_error', 'Overloaded').message, /조금 뒤/);
});

test('작업 공간을 정하지 않고 만든 Claude 키는 다시 만들라고 한다', () => {
  const e = claudeError(400, 'invalid_request_error', 'This API key is not scoped to a workspace, so this request must include the anthropic-workspace-id header with the ID of the workspace to use.');
  assert.match(e.message, /Scope/);
  assert.equal(badKey(e), true);
});

// 안드로이드 대신 답하는 가짜. 앱이 부른 것을 차례로 적는다
type Call = { method: string; options: { key?: string; company?: Company; body?: string } };
let calls: Call[];
let phone: Record<string, object>;
beforeEach(() => {
  calls = [];
  phone = {};
  const saved = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v) },
  });
  globalThis.fetch = async (url, init) => {
    const method = String(url).split('/').at(-1) ?? '';
    calls.push({ method, options: JSON.parse(String(init?.body)) as Call['options'] });
    return Response.json(phone[method]);
  };
});
const PROMPT = { system: '설명서', user: '문서와 요청' };
const sent = () => calls.filter((c) => c.method === 'ask');

test('동의하지 않은 회사로는 보내지 않는다. 동의는 회사마다 따로다', async () => {
  localStorage.setItem('ai-agreed-2', '앞 버전에서 받은 OpenAI 동의');
  phone.status = { company: 'claude' };
  assert.deepEqual(await aiSetup(), { kind: 'consent', company: 'claude' });
  await assert.rejects(askAi(PROMPT), /동의/);
  assert.equal(sent().length, 0);

  phone.ask = { status: 200, body: JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: '답' }] }) };
  agree('claude');
  assert.equal(await askAi(PROMPT), '답');
  assert.equal(sent().length, 1);
  assert.equal(sent()[0].options.company, 'claude');
  assert.equal((JSON.parse(sent()[0].options.body ?? '') as { model: string }).model, 'claude-haiku-5-5');

  phone.status = { company: 'upstage' };
  await assert.rejects(askAi(PROMPT), /동의/);
  assert.equal(sent().length, 1);
});

test('앞 버전에서 OpenAI 에 동의한 사람은 바로 보낸다', async () => {
  localStorage.setItem('ai-agreed-2', '앞 버전에서 받은 OpenAI 동의');
  phone.status = { company: 'openai' };
  phone.ask = { status: 200, body: JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '답' } }] }) };
  assert.deepEqual(await aiSetup(), { kind: 'ready', company: 'openai' });
  assert.equal(await askAi(PROMPT), '답');
  assert.equal(sent()[0].options.company, 'openai');
});

test('키가 없으면 보내지 않고 키를 넣게 한다', async () => {
  phone.status = {};
  assert.deepEqual(await aiSetup(), { kind: 'key' });
  await assert.rejects(askAi(PROMPT), AiKeyError);
  assert.equal(sent().length, 0);
});

test('키를 확인하면 어느 회사의 키인지도 안다', async () => {
  const check = async (reply: object) => {
    phone.checkKey = reply;
    const { kind, ...rest } = await checkAiKey('적은 글');
    return { kind, company: 'company' in rest ? rest.company : undefined };
  };
  const error = (error: object) => JSON.stringify({ error });
  assert.deepEqual(await check({}), { kind: 'notKey', company: undefined });
  assert.deepEqual(await check({ company: 'upstage', status: 400, body: error({ message: 'model is required' }) }), { kind: 'right', company: 'upstage' });
  assert.deepEqual(await check({ company: 'claude', status: 400, body: error({ type: 'invalid_request_error', message: 'max_tokens: Field required' }) }), { kind: 'right', company: 'claude' });
  assert.deepEqual(await check({ company: 'claude', status: 401, body: error({ type: 'authentication_error', message: 'invalid x-api-key' }) }), { kind: 'wrong', company: 'claude' });
  assert.deepEqual(await check({ company: 'claude' }), { kind: 'unsure', company: 'claude' }); // 연결 안 됨
  // 돈이 없다는 400 은 맞는 키라고만 하지 않고 까닭을 알린다
  assert.deepEqual(await check({ company: 'claude', status: 400, body: error({ type: 'invalid_request_error', message: 'Your credit balance is too low' }) }), { kind: 'unsure', company: 'claude' });
});

test('오늘은 세계 표준시가 아니라 휴대폰 날짜다', () => {
  assert.equal(localToday(new Date(2026, 0, 5, 0, 30)), '2026-01-05');
  assert.equal(localToday(new Date(2026, 11, 24, 23, 59)), '2026-12-24');
});
