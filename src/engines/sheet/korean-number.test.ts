// 실행: node --test src/**/*.test.ts (Node 24의 타입 제거 기능으로 바로 돈다)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatDbNum } from './korean-number.ts';

test('견적서 합계 금액을 한글 숫자로 표시한다', () => {
  const format = '[DBNum4][$-412]"일""금"\\ \\:\\ General"원""정"';
  assert.equal(formatDbNum(123456000, format), '일금 : 일억이천삼백사십오만육천원정');
});

test('만 단위가 비어 있으면 건너뛴다', () => {
  assert.equal(formatDbNum(100000005, '[DBNum4]General'), '일억오');
});

test('천 단위 구분 쉼표가 있어도 한 숫자로 읽는다', () => {
  assert.equal(formatDbNum(1234567, '[DBNum4]#,##0'), '일백이십삼만사천오백육십칠');
});

test('DBNum이 없는 형식과 숫자가 아닌 값은 건드리지 않는다', () => {
  assert.equal(formatDbNum(1000, '#,##0'), undefined);
  assert.equal(formatDbNum('일금', '[DBNum4]General'), undefined);
});
