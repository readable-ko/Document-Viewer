import assert from 'node:assert/strict';
import { test } from 'node:test';
import { completionText, lunaRequest } from '../ai/luna.ts';
import { AiKeyError, failure, localToday } from './ai.ts';

test('키가 틀렸을 때만 키를 다시 넣게 하고, 서버가 준 글의 키는 보여 주지 않는다', () => {
  const body = JSON.stringify({ error: { message: 'Incorrect API key provided: sk-abc***xyz', code: 'invalid_api_key' } });
  for (const status of [401, 403]) assert.ok(failure(status, body) instanceof AiKeyError);
  for (const status of [400, 429, 500, 503]) assert.ok(!(failure(status, body) instanceof AiKeyError));
  for (const status of [400, 401, 403, 429, 500]) assert.doesNotMatch(failure(status, body).message, /sk-/);
});

test('OpenAI가 적어 보낸 까닭을 읽어 나눠 알린다. 키 자체가 틀렸을 때만 못 쓰는 키다', () => {
  const read = (status: number, error: { code?: string | null; message: string }) => {
    const e = failure(status, JSON.stringify({ error }));
    assert.ok(e instanceof AiKeyError);
    return e;
  };
  const wrong = read(401, { code: 'invalid_api_key', message: 'Incorrect API key provided: sk-abc***xyz. You can find your API key at' });
  assert.match(wrong.message, /모르는 키/);
  assert.equal(wrong.badKey, true);

  const expired = read(401, { code: null, message: 'This API key has expired.' });
  assert.match(expired.message, /기한이 끝난 키/);
  assert.equal(expired.badKey, true);

  const scope = read(401, { code: 'missing_scope', message: 'You have insufficient permissions for this operation. Missing scopes: model.request.' });
  assert.match(scope.message, /권한이 없어요/);
  assert.equal(scope.badKey, false);

  // 모르는 까닭은 받은 글을 보여 주되 키는 지운다. OpenAI 는 짧은 키를 가리지 않고 되돌려 준다
  const other = read(401, { message: 'Your IP is not authorized. Key sk-short1' });
  assert.match(other.message, /Your IP is not authorized\. Key \(키\)/);
  assert.equal(other.badKey, false);
  assert.match(failure(404, '{"error":{"code":"model_not_found","message":"The model does not exist"}}').message, /The model does not exist/);
  assert.match(failure(401, '').message, /키를 다시 넣어/);
});

test('돈이 떨어진 것과 잠깐 붐비는 것을 나눠 알린다', () => {
  assert.match(failure(429, '{"error":{"code":"insufficient_quota"}}').message, /충전/);
  assert.match(failure(429, '{"error":{"code":"credit_balance_exhausted"}}').message, /충전/);
  assert.match(failure(429, '{"error":{"code":"rate_limit_exceeded"}}').message, /조금 뒤/);
});

test('오늘은 세계 표준시가 아니라 휴대폰 날짜다', () => {
  assert.equal(localToday(new Date(2026, 0, 5, 0, 30)), '2026-01-05');
  assert.equal(localToday(new Date(2026, 11, 24, 23, 59)), '2026-12-24');
});

test('요청은 답을 남기지 않게 하고, 답이 아닌 것은 답으로 읽지 않는다', () => {
  const request = lunaRequest({ system: '설명', user: '부탁' });
  assert.equal(request.store, false);
  assert.equal(request.reasoning_effort, 'medium');
  for (const body of [undefined, null, 'x', {}, { choices: [] }, { choices: [{ finish_reason: 'length', message: { content: '{}' } }] }]) {
    assert.match(completionText(body), /끝내지 못함/);
  }
});
