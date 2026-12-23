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

test('자릿수를 정한 형식은 엑셀처럼 한 자리씩 읽는다', () => {
  assert.equal(formatDbNum(1500000, '[DBNum4]#,##0'), '일,오영영,영영영');
  assert.equal(formatDbNum(10010, '[DBNum4]0'), '일영영일영');
});

test('일반 형식은 큰 수와 소수도 읽는다', () => {
  assert.equal(formatDbNum(12345678901234, '[DBNum4]General'), '일십이조삼천사백오십육억칠천팔백구십만일천이백삼십사');
  assert.equal(formatDbNum(1500.05, '[DBNum4]General'), '일천오백.영오');
});

test('DBNum이 없는 형식과 숫자가 아닌 값은 건드리지 않는다', () => {
  assert.equal(formatDbNum(1000, '#,##0'), undefined);
  assert.equal(formatDbNum('일금', '[DBNum4]General'), undefined);
});
