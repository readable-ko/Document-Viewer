import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copyName, parseCellText } from './cell-input.ts';

test('숫자 칸은 쉼표를 빼고 숫자로 읽고, 숫자가 아니면 거부한다', () => {
  const current = { kind: 'number', value: 1 } as const;
  assert.deepEqual(parseCellText('1,500,000', current), { ok: true, input: { kind: 'number', value: 1500000 } });
  assert.deepEqual(parseCellText(' -3.5 ', current), { ok: true, input: { kind: 'number', value: -3.5 } });
  assert.deepEqual(parseCellText('', current), { ok: true, input: { kind: 'empty' } });
  assert.deepEqual(parseCellText('천원', current), { ok: false, message: '숫자만 넣어 주세요' });
});

test('글자 칸은 숫자처럼 보여도 글자로 둔다', () => {
  assert.deepEqual(parseCellText('001', { kind: 'text', value: 'A' }), { ok: true, input: { kind: 'text', value: '001' } });
});

test('빈 칸은 숫자처럼 보이면 숫자, 아니면 글자로 넣는다', () => {
  const empty = { kind: 'empty' } as const;
  assert.deepEqual(parseCellText('12', empty), { ok: true, input: { kind: 'number', value: 12 } });
  assert.deepEqual(parseCellText('볼트', empty), { ok: true, input: { kind: 'text', value: '볼트' } });
});

test('사본 이름에 _수정을 한 번만 붙인다', () => {
  assert.equal(copyName('견적서.xlsx'), '견적서_수정.xlsx');
  assert.equal(copyName('견적서_수정.XLSX'), '견적서_수정.xlsx');
});
