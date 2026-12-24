import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copyName, renameTo, sendName, splitName } from './copy-name.ts';

test('사본 이름에 _수정을 한 번만 붙인다', () => {
  assert.equal(copyName('견적서.xlsx', 'xlsx'), '견적서_수정.xlsx');
  assert.equal(copyName('견적서_수정.XLSX', 'xlsx'), '견적서_수정.xlsx');
  assert.equal(copyName('신청서.hwp', 'hwp'), '신청서_수정.hwp');
});

test('옛 엑셀은 xlsx 이름으로 보낸다', () => {
  assert.equal(copyName('견적서.xls', 'xlsx'), '견적서_수정.xlsx');
  assert.equal(copyName('견적서.XLS', 'xlsx'), '견적서_수정.xlsx');
  assert.equal(sendName({ name: '3월 견적.xls', renamed: true }, 'xlsx'), '3월 견적.xlsx');
});

test('확장자가 없는 이름에는 확장자를 붙인다', () => {
  assert.equal(copyName('문서', 'hwp'), '문서_수정.hwp');
});

test('이름과 확장자를 나눈다', () => {
  assert.deepEqual(splitName('견적서 1.2.xlsx'), { base: '견적서 1.2', extension: '.xlsx' });
  assert.deepEqual(splitName('계획 v1.2'), { base: '계획 v1.2', extension: '' });
});

test('이름을 바꿔도 확장자는 그대로다', () => {
  assert.deepEqual(renameTo('견적서.xlsx', ' 3월 견적 '), { kind: 'ok', name: '3월 견적.xlsx' });
  // 확장자까지 적어도 두 번 붙지 않는다
  assert.deepEqual(renameTo('견적서.xlsx', '3월 견적.XLSX'), { kind: 'ok', name: '3월 견적.xlsx' });
  assert.deepEqual(renameTo('견적서.xlsx', '3월 견적.pdf'), { kind: 'ok', name: '3월 견적.pdf.xlsx' });
});

test('파일 이름에 쓸 수 없는 글자를 바꾼다', () => {
  assert.deepEqual(renameTo('a.hwp', '3/11 견적: 최종?'), { kind: 'ok', name: '3_11 견적_ 최종_.hwp' });
  assert.deepEqual(renameTo('a.hwp', '..견적.'), { kind: 'ok', name: '견적.hwp' });
});

test('빈 이름과 너무 긴 이름은 받지 않는다', () => {
  assert.equal(renameTo('a.hwp', '  ').kind, 'error');
  assert.equal(renameTo('a.hwp', '.hwp').kind, 'error');
  assert.equal(renameTo('a.hwp', '가'.repeat(66)).kind, 'ok');
  assert.equal(renameTo('a.hwp', '가'.repeat(67)).kind, 'error');
});

test('직접 지은 이름으로 보낼 때는 _수정을 붙이지 않는다', () => {
  assert.equal(sendName({ name: '견적서.xlsx' }, 'xlsx'), '견적서_수정.xlsx');
  assert.equal(sendName({ name: '3월 견적.xlsx', renamed: true }, 'xlsx'), '3월 견적.xlsx');
  assert.equal(sendName({ name: '3월 견적', renamed: true }, 'xlsx'), '3월 견적.xlsx');
});
