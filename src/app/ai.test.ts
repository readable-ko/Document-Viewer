import assert from 'node:assert/strict';
import { test } from 'node:test';
import { completionText, lunaRequest } from '../ai/luna.ts';
import { AiKeyError, failure, localToday } from './ai.ts';

test('키가 틀렸을 때만 키를 다시 넣게 하고, 서버가 준 글은 보여 주지 않는다', () => {
  const body = JSON.stringify({ error: { message: 'Incorrect API key provided: sk-abc***xyz', code: 'invalid_api_key' } });
  for (const status of [401, 403]) assert.ok(failure(status, body) instanceof AiKeyError);
  for (const status of [400, 429, 500, 503]) assert.ok(!(failure(status, body) instanceof AiKeyError));
  for (const status of [400, 401, 403, 429, 500]) assert.doesNotMatch(failure(status, body).message, /sk-/);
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
