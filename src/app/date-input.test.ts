import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dateText, longDate, parseDate } from './date-input.ts';

const parse = (text: string) => parseDate(text, false, 2026);

test('흔히 쓰는 날짜 모양을 모두 같은 날로 읽는다', () => {
  for (const text of ['2026-03-11', '2026-3-11', '2026.3.11', '2026. 3. 11.', '2026/03/11', '26.3.11', '2026년 3월 11일', '20260311', '3/11', '3월 11일', ' 3-11 ']) {
    assert.equal(parse(text), 46092, text);
  }
});

test('날짜가 아니면 읽지 않는다', () => {
  for (const text of ['2026-02-30', '2026-13-01', '미정', '1500', '3.5.', '1-2-3-4', '1900-01-15', '']) {
    if (text === '3.5.') assert.equal(parse(text), parse('2026-03-05'));
    else assert.equal(parse(text), undefined, text);
  }
});

test('날 수를 날짜로 바꾸고 되돌리면 같다. 1904년 기준 파일도 같다', () => {
  assert.equal(dateText(46092, false), '2026-03-11');
  assert.equal(dateText(46092.75, false), '2026-03-11');
  assert.equal(dateText(44630, true), '2026-03-11');
  assert.equal(parseDate('2026-03-11', true, 2026), 44630);
  assert.equal(dateText(15, false), undefined);
  assert.equal(longDate(46092, false), '2026년 3월 11일 수요일');
});
