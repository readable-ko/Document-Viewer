import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inputText, parseCellText } from './cell-input.ts';

test('숫자 칸은 쉼표를 빼고 숫자로 읽고, 숫자가 아니면 글자로 넣는다', () => {
  const current = { kind: 'number', value: 1500 } as const;
  assert.deepEqual(parseCellText('1,500,000', current), { kind: 'number', value: 1500000 });
  assert.deepEqual(parseCellText(' -3.5 ', current), { kind: 'number', value: -3.5 });
  assert.deepEqual(parseCellText('', current), { kind: 'empty' });
  assert.deepEqual(parseCellText('별도', current), { kind: 'text', value: '별도' });
  assert.deepEqual(parseCellText('1500원', current), { kind: 'text', value: '1500원' });
});

test('글자 칸에 숫자를 넣으면 숫자가 되어 합계에 들어간다', () => {
  assert.deepEqual(parseCellText('1,500', { kind: 'text', value: '협의' }), { kind: 'number', value: 1500 });
});

test('글자 칸의 번호는 글자로 둔다', () => {
  assert.deepEqual(parseCellText('001', { kind: 'text', value: 'A' }), { kind: 'text', value: '001' });
  assert.deepEqual(parseCellText('1002', { kind: 'text', value: '1001' }), { kind: 'text', value: '1002' });
  assert.deepEqual(parseCellText('1234567890123456', { kind: 'text', value: '계좌' }), { kind: 'text', value: '1234567890123456' });
});

test('끝에 새로 붙은 줄바꿈만 뗀다', () => {
  assert.deepEqual(parseCellText('자재\n', { kind: 'empty' }), { kind: 'text', value: '자재' });
  assert.deepEqual(parseCellText('첫 줄\n둘째 줄\n\n', { kind: 'text', value: '첫 줄' }), { kind: 'text', value: '첫 줄\n둘째 줄' });
  assert.deepEqual(parseCellText('새 글\n', { kind: 'text', value: '옛 글\n' }), { kind: 'text', value: '새 글\n' });
});

test('날짜 칸은 날짜로 보여 주고 날짜로 읽는다', () => {
  const current = { kind: 'number', value: 46092 } as const;
  const date = { date1904: false };
  assert.equal(inputText(current, date), '2026-03-11');
  assert.deepEqual(parseCellText('2026.3.12', current, date), { kind: 'number', value: 46093 });
  assert.deepEqual(parseCellText('미정', current, date), { kind: 'text', value: '미정' });
  assert.deepEqual(parseCellText('2026-03-12', { kind: 'text', value: '미정' }, date), { kind: 'number', value: 46093 });
  // 날짜 칸이 아니면 3/11 이나 2026-03-11 은 글자다
  assert.deepEqual(parseCellText('2026-03-12', { kind: 'empty' }), { kind: 'text', value: '2026-03-12' });
});

test('빈 칸은 숫자처럼 보이면 숫자, 아니면 글자로 넣는다', () => {
  const empty = { kind: 'empty' } as const;
  assert.deepEqual(parseCellText('12', empty), { kind: 'number', value: 12 });
  assert.deepEqual(parseCellText('볼트', empty), { kind: 'text', value: '볼트' });
});
